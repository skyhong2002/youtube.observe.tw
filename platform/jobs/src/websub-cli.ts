import { randomUUID } from 'node:crypto';
import { Redis } from 'ioredis';
import type { Connection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { connectDatabase, withWriterLock } from './database.js';
import { assertExecute, executionPolicy } from './policy.js';
import { workflowShutdownSignal } from '../../shared/shutdown.js';
import { isLiveCandidate, isLiveThumbnail, MysqlQuotaLedger, publishUploads, YoutubeDataApiClient, YoutubeError, type PlaylistItem } from '@youtube-board/ingestion';
import { youtubeQuotaOptions, youtubeRetryOptions } from './youtube-cli.js';
import {
  WEBSUB_CHANNEL_ID, WEBSUB_COMMAND, WEBSUB_VIDEO_ID, WEBSUB_HUB_URL, WEBSUB_JOB, WEBSUB_LEASE_SECONDS, callbackUrl, hubSecret, websubKeys, websubSecret, websubTopic,
} from '../../shared/websub.js';

export { WEBSUB_COMMAND, WEBSUB_JOB };
/** The news and politics scope of /live/current: editorials, politicians, TV, news, parties, radio. */
export const WEBSUB_DEFAULT_TAGS = [1, 2, 12, 13, 14, 81];
const DRAIN_LIMIT = 500, FIRST_RUN_WINDOW_MINUTES = 30, NOTICE_RETENTION_DAYS = 3, VERIFY_RETENTION_DAYS = 35, PRUNE_LIMIT = 1000, WATCH_LIMIT = 2000, WATCH_RECHECK_MS = 10 * 60 * 1000, WATCH_EXPIRE_MS = 2 * 3600 * 1000, LOOKUP_BATCH = 50, LOOKUP_INTERVAL_MS = 4 * 60 * 1000, LOOKUP_MAX_API_ATTEMPTS = 3, RENEW_BEFORE_MS = 24 * 3600 * 1000, ACCEPTED_RETRY_MS = 6 * 3600 * 1000, FAILED_RETRY_MS = 30 * 60 * 1000, MAX_CONSECUTIVE_FAILURES = 5;

export function validateWebsubArguments(args: string[]) {
  if (args[0] !== WEBSUB_COMMAND || args.length > 4) throw new Error('Invalid WebSub command');
  let execute = false, limit = 40, tagIds = WEBSUB_DEFAULT_TAGS;
  const seen = new Set<string>();
  for (const arg of args.slice(1)) {
    if (arg === '--execute' && !execute) { execute = true; continue; }
    const match = /^--(limit|or)=(\d+(?:,\d+)*)$/.exec(arg);
    if (!match || seen.has(match[1]!)) throw new Error('Invalid WebSub option');
    seen.add(match[1]!);
    if (match[1] === 'limit') { limit = Number(match[2]); if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new Error('Invalid WebSub subscription cap'); }
    else { tagIds = match[2]!.split(',').map(Number); if (tagIds.length > 20 || tagIds.some(id => id < 1 || id > 2147483647)) throw new Error('Invalid WebSub taxonomy IDs'); }
  }
  return { execute, limit, tagIds };
}

function websubRedis(env: NodeJS.ProcessEnv) {
  const url = new URL(env.REDIS_URL ?? 'redis://127.0.0.1:26379');
  if (env.APP_ENV !== 'production' && !['127.0.0.1', 'localhost', 'redis'].includes(url.hostname)) throw new Error('Local worker requires local Redis');
  const redis = new Redis(url.toString(), { maxRetriesPerRequest: 1, connectTimeout: 3000, commandTimeout: 3000, retryStrategy: times => times <= 2 ? 100 : null });
  redis.on('error', () => {});
  return redis;
}
/** Channels whose uploads or live streams the news/politics pages should see within minutes. */
export async function scopedChannels(db: Connection, tagIds: number[]) {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT DISTINCT c.youtube_id FROM urt_channel c JOIN urt_count n ON n.u_id = c.u_id WHERE (c.flag_del IS NULL OR c.flag_del < 1) AND c.youtube_id LIKE 'UC%' AND (${tagIds.map(() => 'n.tags LIKE ?').join(' OR ')}) ORDER BY c.youtube_id`,
    tagIds.map(id => `%[${id}]%`));
  return rows.map(row => String(row.youtube_id)).filter(id => WEBSUB_CHANNEL_ID.test(id));
}

/** Looks up notified videos by id; `null` when the job has no YouTube access (no key configured). */
export type VideoLookup = ((videoIds: string[]) => Promise<PlaylistItem[]>) | null;
type Watched = { channelId: string; first: number; last: number; checks: number; requireLiveRow?: boolean };
/** The optional fifth field records live-row intent before publication. Older watch entries have four fields. */
function parseWatch(value: string): Watched | null {
  const [channelId = '', first, last, checks, publication] = value.split('|');
  const numbers = [first, last, checks].map(Number);
  return WEBSUB_CHANNEL_ID.test(channelId) && numbers.every(n => Number.isSafeInteger(n) && n >= 0) ? { channelId, first: numbers[0]!, last: numbers[1]!, checks: numbers[2]!, requireLiveRow: publication === 'live' } : null;
}
const watchValue = (w: Watched) => `${w.channelId}|${w.first}|${w.last}|${w.checks}${w.requireLiveRow ? '|live' : ''}`;

/**
 * Turn pushed notices into stored videos without spending general discovery slots. Metadata edits for fully stored
 * videos are ignored. An unknown or partially stored video is watched and looked up by id with videos.list: one quota unit
 * covers up to 50 notified videos across channels, where reading each channel's uploads playlist would cost one unit per
 * channel. Publication fills missing rows in urt_video, urt_video_schedule and, for live or upcoming broadcasts,
 * urt_video_live. Existing metadata and polling state are preserved.
 *
 * The hub can announce a video before YouTube serves it (still processing, scheduled privately), so a video the lookup
 * does not return stays watched and is asked again every ten minutes for up to two hours. Lookups run at most every four
 * minutes unless a full batch is waiting, which bounds the quota at roughly 360–720 units a day.
 */
export async function drainNotices(db: Connection, redis: Redis, assertOwnership: () => Promise<void>, lookup: VideoLookup = null, now = Date.now()) {
  // The cursor is the last processed row id. Without one (first run, or Redis lost it) only the recent past is read.
  const stored = await redis.get(websubKeys.cursor), cursor = stored !== null && /^\d+$/.test(stored) ? stored : null;
  const [popped] = await db.query<RowDataPacket[]>(
    `SELECT id, channel_id, video_id FROM ts_websub_events WHERE kind = 'notice' AND ${cursor !== null ? 'id > ?' : `received_at >= UTC_TIMESTAMP() - INTERVAL ${FIRST_RUN_WINDOW_MINUTES} MINUTE`} ORDER BY id LIMIT ?`,
    cursor !== null ? [cursor, DRAIN_LIMIT] : [DRAIN_LIMIT]);
  const watch = await redis.hgetall(websubKeys.watch);
  const noticed: { channelId: string; videoId: string }[] = [];
  let invalid = 0;
  for (const row of popped) {
    const channelId = String(row.channel_id), videoId = String(row.video_id);
    if (WEBSUB_CHANNEL_ID.test(channelId) && WEBSUB_VIDEO_ID.test(videoId)) noticed.push({ channelId, videoId }); else invalid++;
  }
  const watchedEntries = Object.entries(watch).map(([videoId, value]) => [videoId, parseWatch(value)] as const);
  const requireLive = new Set(watchedEntries.filter(([, entry]) => entry?.requireLiveRow).map(([videoId]) => videoId));
  const wanted = [...new Set([...noticed.map(event => event.videoId), ...Object.keys(watch)])], known = new Set<string>();
  if (wanted.length) {
    const [rows] = await db.query<RowDataPacket[]>(
      `SELECT v.videoId, v.thumbnails, s.pk AS schedulePk, l.pk AS livePk
       FROM urt_video v
       LEFT JOIN urt_video_schedule s ON s.videoId = v.videoId AND BINARY s.videoId = BINARY v.videoId
       LEFT JOIN urt_video_live l ON l.videoId = v.videoId AND BINARY l.videoId = BINARY v.videoId
       WHERE v.videoId IN (?)`, [wanted]);
    for (const row of rows) {
      const videoId = String(row.videoId);
      if (row.livePk === null && isLiveThumbnail(String(row.thumbnails ?? ''))) requireLive.add(videoId);
      if (row.schedulePk !== null && (row.livePk !== null || !requireLive.has(videoId))) known.add(videoId);
    }
  }
  const active = new Map<string, Watched>(), changed = new Set<string>(), removals: string[] = [];
  let ignored = 0, watched = 0, resolved = 0, expired = 0;
  for (const [videoId, entry] of watchedEntries) {
    if (entry && known.has(videoId)) { removals.push(videoId); resolved++; }
    else if (!entry || now - entry.first > WATCH_EXPIRE_MS) { removals.push(videoId); expired++; }
    else active.set(videoId, entry);
  }
  for (const { channelId, videoId } of noticed) {
    if (known.has(videoId)) { ignored++; continue; }
    if (active.has(videoId) || removals.includes(videoId) || active.size >= WATCH_LIMIT) continue;
    active.set(videoId, { channelId, first: now, last: 0, checks: 0 }); changed.add(videoId); watched++;
  }
  const due = [...active].filter(([, w]) => w.checks === 0 || now - w.last >= WATCH_RECHECK_MS)
    // Stable sort: within equal times, notices keep their arrival order.
    .sort(([, x], [, y]) => Number(x.checks > 0) - Number(y.checks > 0) || x.last - y.last || x.first - y.first).slice(0, LOOKUP_BATCH);
  const lastLookup = Number(await redis.get(websubKeys.lookup) ?? 0);
  const lookups = { attempted: 0, published: 0, live: 0, unavailable: 0, unknownChannel: 0, failed: false };
  if (lookup && due.length && (due.length >= LOOKUP_BATCH || !Number.isSafeInteger(lastLookup) || now - lastLookup >= LOOKUP_INTERVAL_MS)) {
    await assertOwnership();
    await redis.set(websubKeys.lookup, String(now));
    lookups.attempted = due.length;
    let found: PlaylistItem[] | null = null;
    try { found = await lookup(due.map(([videoId]) => videoId)); } catch (error) { if (!(error instanceof YoutubeError)) throw error; lookups.failed = true; }
    if (found) {
      const byVideo = new Map(found.map(item => [item.videoId, item])), channels = new Map<string, number>();
      const channelIds = [...new Set(found.map(item => item.channelId))];
      if (channelIds.length) {
        const [rows] = await db.query<RowDataPacket[]>('SELECT u_id, youtube_id FROM urt_channel WHERE youtube_id IN (?) AND flag_del IS NULL', [channelIds]);
        for (const row of rows) channels.set(String(row.youtube_id), Number(row.u_id));
      }
      for (const [videoId, entry] of due) {
        const item = byVideo.get(videoId), uId = item ? channels.get(item.channelId) : undefined;
        if (item && uId !== undefined) {
          const requireLiveRow = requireLive.has(videoId) || isLiveCandidate(item);
          // The API can flag live videos with ordinary thumbnails. Preserve that evidence before any DB write.
          if (requireLiveRow && !entry.requireLiveRow) {
            await redis.hset(websubKeys.watch, videoId, watchValue({ ...entry, requireLiveRow }));
          }
          await publishUploads({ db, now: new Date(now), assertOwnership, insertOnly: true, requireLiveRow }, uId, [item]);
          if (requireLiveRow) lookups.live++;
          lookups.published++; active.delete(videoId); changed.delete(videoId); removals.push(videoId);
        } else if (item) { lookups.unknownChannel++; active.delete(videoId); changed.delete(videoId); removals.push(videoId); }
        else { lookups.unavailable++; active.set(videoId, { ...entry, last: now, checks: entry.checks + 1 }); changed.add(videoId); }
      }
    }
  }
  for (const videoId of changed) await redis.hset(websubKeys.watch, videoId, watchValue(active.get(videoId)!));
  if (popped.length) await redis.set(websubKeys.cursor, String(popped[popped.length - 1]!.id));
  if (removals.length) await redis.hdel(websubKeys.watch, ...removals);
  const counters = { drained: popped.length, ignored, watched, resolved, expired, published: lookups.published, published_live: lookups.live, unavailable: lookups.unavailable, unknown_channel: lookups.unknownChannel, lookups: lookups.attempted ? 1 : 0, lookup_failed: lookups.failed ? 1 : 0 };
  for (const [field, count] of Object.entries(counters)) if (count) await redis.hincrby(websubKeys.stats, field, count);
  return { drained: popped.length, invalid, ignored, watched, resolved, expired, watching: active.size, due: due.length, lookups };
}

/** Subscription leases the hub confirmed (the receiver records each verification), as channelId -> expiry in epoch ms. */
export async function loadLeases(db: Connection, now: number) {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT e.channel_id, TIMESTAMPDIFF(SECOND, UTC_TIMESTAMP(), e.received_at + INTERVAL e.lease_seconds SECOND) AS remaining
     FROM ts_websub_events e JOIN (SELECT channel_id, MAX(id) AS id FROM ts_websub_events WHERE kind = 'verify' GROUP BY channel_id) latest ON latest.id = e.id`);
  return new Map(rows.map(row => [String(row.channel_id), now + Number(row.remaining) * 1000]));
}
/** Notices are consumed within minutes; verifications must outlive the longest lease the hub can grant. */
export async function pruneEvents(db: Connection, assertOwnership: () => Promise<void>) {
  await assertOwnership();
  const [notices] = await db.execute<ResultSetHeader>(`DELETE FROM ts_websub_events WHERE kind = 'notice' AND received_at < UTC_TIMESTAMP() - INTERVAL ${NOTICE_RETENTION_DAYS} DAY LIMIT ${PRUNE_LIMIT}`);
  const [verifications] = await db.execute<ResultSetHeader>(`DELETE FROM ts_websub_events WHERE kind = 'verify' AND received_at < UTC_TIMESTAMP() - INTERVAL ${VERIFY_RETENTION_DAYS} DAY LIMIT ${PRUNE_LIMIT}`);
  return { notices: notices.affectedRows, verifications: verifications.affectedRows };
}

type Subscribe = (body: URLSearchParams) => Promise<number>;
const postToHub: Subscribe = async body => {
  const response = await fetch(WEBSUB_HUB_URL, { method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body, signal: AbortSignal.timeout(10000) });
  await response.body?.cancel();
  return response.status;
};
/**
 * Ask the hub to subscribe the next batch of channels. The lease itself is written by the receiver when the hub
 * verifies the callback, so "requested" and "established" stay separate: a channel is asked again only when it has
 * no lease, or its lease ends within a day, and never more often than the retry hold.
 */
export async function renewSubscriptions(redis: Redis, channels: string[], options: { secret: string; origin: string; limit: number; now: number; leases: ReadonlyMap<string, number>; subscribe?: Subscribe; assertOwnership: () => Promise<void> }) {
  const holds = channels.length ? await redis.hmget(websubKeys.retry, ...channels) : [];
  const due = channels.flatMap((channelId, index) => {
    const lease = options.leases.get(channelId) ?? 0, hold = holds[index] == null ? 0 : Number(holds[index]);
    return hold <= options.now && lease < options.now + RENEW_BEFORE_MS ? [{ channelId, lease }] : [];
  }).sort((a, b) => a.lease - b.lease || (a.channelId < b.channelId ? -1 : 1));
  const subscribe = options.subscribe ?? postToHub;
  let accepted = 0, failed = 0, consecutive = 0, attempted = 0;
  for (const { channelId } of due.slice(0, options.limit)) {
    await options.assertOwnership();
    attempted++;
    let status = 0;
    try {
      status = await subscribe(new URLSearchParams({
        'hub.callback': callbackUrl(options.origin, options.secret, channelId), 'hub.topic': websubTopic(channelId), 'hub.verify': 'async', 'hub.mode': 'subscribe',
        'hub.secret': hubSecret(options.secret, channelId), 'hub.lease_seconds': String(WEBSUB_LEASE_SECONDS),
      }));
    } catch { /* network failure: counted below */ }
    const ok = status === 202 || status === 204;
    await redis.hset(websubKeys.retry, channelId, String(options.now + (ok ? ACCEPTED_RETRY_MS : FAILED_RETRY_MS)));
    if (ok) { accepted++; consecutive = 0; } else { failed++; if (++consecutive >= MAX_CONSECUTIVE_FAILURES) break; }
  }
  if (accepted) await redis.hincrby(websubKeys.stats, 'subscribe_accepted', accepted);
  if (failed) await redis.hincrby(websubKeys.stats, 'subscribe_failed', failed);
  const established = channels.filter(channelId => (options.leases.get(channelId) ?? 0) > options.now).length;
  return { scoped: channels.length, established, due: due.length, attempted, accepted, failed, stoppedEarly: consecutive >= MAX_CONSECUTIVE_FAILURES };
}

/** videos.list through the shared daily quota ledger, like every other YouTube source job. */
function videoLookup(db: Connection, env: NodeJS.ProcessEnv): VideoLookup {
  const keys = [env.YOUTUBE_API_KEY ?? '', ...(env.YOUTUBE_API_KEYS ?? '').split(',')];
  if (!keys.some(key => key.trim())) return null;
  const youtube = new YoutubeDataApiClient({ ...youtubeRetryOptions(env), keys, ledger: (({ dailyBudget, keyBudget }) => new MysqlQuotaLedger(db, dailyBudget, undefined, undefined, keyBudget))(youtubeQuotaOptions(env, WEBSUB_JOB)), maxAttempts: LOOKUP_MAX_API_ATTEMPTS });
  return videoIds => youtube.videoUploads(videoIds);
}
export async function executeWebsubWorkflow(args: string[], env: NodeJS.ProcessEnv, scheduled = false) {
  const input = validateWebsubArguments(args);
  // A dry run neither connects nor contacts the hub.
  if (!input.execute) return { mode: 'dry-run', workflow: WEBSUB_JOB, ...input, externalCalls: 0, sourceWrites: 0 };
  assertExecute(WEBSUB_JOB, executionPolicy(env, 'execute', scheduled));
  const secret = websubSecret(env), origin = env.TS_WEBSUB_CALLBACK_ORIGIN ?? 'https://youtube.observe.tw';
  if (!secret) throw new Error('WebSub is not enabled: TS_WEBSUB_ENABLED and WEBSUB_SECRET are required');
  const parsed = new URL(origin);
  if (parsed.protocol !== 'https:' || parsed.pathname !== '/' || parsed.search || parsed.hash || parsed.username || parsed.password) throw new Error('Invalid WebSub callback origin');
  const db = await connectDatabase(env), redis = websubRedis(env);
  try {
    return await withWriterLock(db, WEBSUB_JOB, async assertOwnership => {
      const executionKey = randomUUID();
      await assertOwnership();
      await db.execute('INSERT INTO ts_job_runs(job_key,execution_key,status) VALUES(?,?,?)', [WEBSUB_JOB, executionKey, 'running']);
      try {
        const drained = await drainNotices(db, redis, assertOwnership, videoLookup(db, env));
        workflowShutdownSignal().throwIfAborted();
        const now = Date.now(), subscriptions = await renewSubscriptions(redis, await scopedChannels(db, input.tagIds), { secret, origin: parsed.origin, limit: input.limit, now, leases: await loadLeases(db, now), assertOwnership });
        const pruned = await pruneEvents(db, assertOwnership);
        const result = { executionKey, drained, subscriptions, pruned };
        await db.execute('UPDATE ts_job_runs SET status=?,result=? WHERE job_key=? AND execution_key=?', [subscriptions.stoppedEarly || drained.lookups.failed ? 'incomplete' : 'completed', JSON.stringify(result), WEBSUB_JOB, executionKey]);
        return result;
      } catch (error) {
        await db.execute('UPDATE ts_job_runs SET status=?,result=? WHERE job_key=? AND execution_key=?', ['failed', JSON.stringify({ error: 'websub-sync-failed' }), WEBSUB_JOB, executionKey]).catch(() => {});
        throw error;
      }
    });
  } finally { redis.disconnect(); await db.end(); }
}
export async function handleWebsubCli(args: string[], env: NodeJS.ProcessEnv) {
  if (args[0] !== WEBSUB_COMMAND) return false;
  console.log(JSON.stringify(await executeWebsubWorkflow(args, env))); return true;
}
