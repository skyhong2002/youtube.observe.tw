import { expect, it } from 'vitest';
import { randomUUID,createHash } from 'node:crypto';
import type { Connection, RowDataPacket } from 'mysql2/promise';
import type { SQL } from 'drizzle-orm';
import { MySqlDialect } from 'drizzle-orm/mysql-core';
import type { Row } from '../../api/src/db/client.js';
import { videoTagEvidence } from '../../api/src/reports/vocabulary.js';
import { isolatedTestEnv } from '../../shared/test-database.js';
import { connectDatabase, withWriterLock } from '../src/database.js';
import { SOURCE, aggregateTerms, type VocabularySnapshot } from '../src/vocabulary.js';
import { VIDEO_EVIDENCE_JOB,VIDEO_QUALITY_JOB } from '../src/video-evidence.js';
import { RECENT_VIDEO_EVIDENCE_JOB, RECENT_CHECKPOINT, recentCheckpointKey, validateRecentArguments, validateRecentInput, planRecentWindow, parseRecentCheckpoint, continueRecentMatching, matchRecentVideoBatch } from '../src/recent-video-evidence.js';
import { validateWorkflowInput } from '../src/workflow-registry.js';
import { planSchedules, type ScheduleConfig } from '../src/scheduler.js';
const now = new Date('2090-01-10T04:00:00.000Z');
const input = { limit: 2, dailyLimit: 20, execute: true };
it('bounds CLI candidate selection while queue ownership retains its narrow option allowlist', () => {
  expect(validateRecentArguments(['videos:match:recent'])).toEqual({ limit: 100, dailyLimit: 5000, execute: false });
  expect(validateRecentArguments(['videos:match:recent', '--limit=500', '--daily-limit=20000', '--execute'])).toEqual({ limit: 500, dailyLimit: 20000, execute: true });
  for (const args of [['--limit=501'], ['--limit=0'], ['--daily-limit=50001'], ['--version=../old'], ['--version='], ['--version=a','--version=b'], ['--after-pk=0'], ['--execute', '--dry-run'], ['--limit=1', '--limit=2']]) expect(() => validateRecentArguments(['videos:match:recent', ...args])).toThrow();
  expect(validateRecentArguments(['videos:match:recent','--version=candidate_v2'])).toMatchObject({version:'candidate_v2'});
  expect(() => validateRecentInput({ ...input, execute: 'true' as unknown as boolean })).toThrow();
  expect(() => validateWorkflowInput(RECENT_VIDEO_EVIDENCE_JOB, { options: { limit: 501 } })).toThrow();
  expect(() => validateWorkflowInput(VIDEO_EVIDENCE_JOB, { options: { limit: 501 } })).toThrow();
  expect(() => validateWorkflowInput(RECENT_VIDEO_EVIDENCE_JOB, { options: { version: 'old' } })).toThrow();
});
it('pins a Taipei fifteen-day window, resumes it, and resets only for new vocabulary or refresh trigger', () => {
  const first = planRecentWindow(null, 'v1', now);
  expect(first.checkpoint).toMatchObject({ schemaVersion: 3, windowFrom: '2089-12-26 12:00:00', windowUntil: '2090-01-10 12:00:00', cursor: null });
  expect(planRecentWindow(first.checkpoint, 'v1', new Date(+now + 3_600_000))).toEqual({ checkpoint: first.checkpoint, action: 'resume' });
  const complete = { ...first.checkpoint, completedAt: now.toISOString() };
  expect(planRecentWindow(complete, 'v1', new Date(+now + 10 * 60_000 - 1)).action).toBe('up-to-date');
  expect(planRecentWindow(complete, 'v1', new Date(+now + 10 * 60_000)).action).toBe('new-window');
  expect(planRecentWindow(complete, 'v2', new Date(+now + 1)).action).toBe('new-vocabulary');
  const nearMidnight = planRecentWindow(null, 'v1', new Date('2090-01-10T15:59:00.000Z')).checkpoint;
  nearMidnight.completedAt = nearMidnight.startedAt;
  expect(planRecentWindow(nearMidnight, 'v1', new Date('2090-01-10T16:00:00.000Z')).action).toBe('new-window');
  nearMidnight.completedAt = '2090-01-10T16:01:00.000Z';
  expect(planRecentWindow(nearMidnight, 'v1', new Date('2090-01-10T16:02:00.000Z')).action).toBe('up-to-date');
  expect(() => planRecentWindow(complete, 'v1', new Date(+now - 1))).toThrow('backwards');
});
it('rejects corrupt or widened durable checkpoint bounds', () => {
  const state = planRecentWindow(null, 'v1', now).checkpoint;
  expect(parseRecentCheckpoint(JSON.stringify(state))).toEqual(state);
  const sevenDay = { ...state, schemaVersion: 2, windowFrom: '2090-01-03 12:00:00' };
  sevenDay.generation = createHash('sha256').update(JSON.stringify([sevenDay.vocabularyVersion, sevenDay.windowFrom, sevenDay.windowUntil, sevenDay.ruleVersion])).digest('hex');
  expect(parseRecentCheckpoint(JSON.stringify(sevenDay))).toEqual(sevenDay);
  expect(() => parseRecentCheckpoint(JSON.stringify({ ...sevenDay, schemaVersion: 3 }))).toThrow();
  for (const patch of [{ windowFrom: '2080-01-01 00:00:00' }, { processed: 1 }, { cursor: { publishedAt: '2090-01-10 12:00:00', pk: 3 } }, { completedAt: '2000-01-01T00:00:00.000Z' }, { generation: 'bad' }]) expect(() => parseRecentCheckpoint(JSON.stringify({ ...state, ...patch }))).toThrow();
});
it('schedules the continuation without stale static date or pk parameters', () => {
  const config: ScheduleConfig = { version: 1, timezone: 'Asia/Taipei', schedules: [{ id: 'recent-evidence', workflow: RECENT_VIDEO_EVIDENCE_JOB, cron: '*/5 * * * *', options: { limit: 100, 'daily-limit': 20000 } }] };
  expect(planSchedules(config, now, 1)[0]?.input.options).toEqual({ 'daily-limit': 20000, limit: 100 });
  expect(() => planSchedules({ ...config, schedules: [{ ...config.schedules[0]!, window: 'previous-day' }] }, now, 1)).toThrow();
});
it('refuses execute before connecting when ownership gates are absent', async () => {
  await expect(matchRecentVideoBatch(input, { APP_ENV: 'test' })).rejects.toThrow('disabled');
});
interface Fixture { db: Connection; version: string; base: number; publish: (id: string) => Promise<void>; add: (offset: number, publishedAt: string, videoId?: string) => Promise<void>; run: (patch?: Partial<typeof input>, at?: Date, connection?: Connection, clock?: () => Date) => Promise<Awaited<ReturnType<typeof continueRecentMatching>>> }
async function fixture(work: (value: Fixture) => Promise<void>) {
  const db = await connectDatabase(isolatedTestEnv());
  const version = 'recent_' + randomUUID().replaceAll('-', ''), base = 2000000000 + Math.floor(Math.random() * 1000000), versions: string[] = [];
  const [previous] = await db.query<RowDataPacket[]>('SELECT run_id FROM ts_vocabulary_current WHERE source=?', [SOURCE]);
  const [saved] = await db.query<RowDataPacket[]>('SELECT execution_key,status,result FROM ts_job_runs WHERE job_key=?', [RECENT_VIDEO_EVIDENCE_JOB]);
  await db.execute('DELETE FROM ts_job_runs WHERE job_key=?', [RECENT_VIDEO_EVIDENCE_JOB]);
  const publish = async (id: string) => {
    versions.push(id);
    const snapshot: VocabularySnapshot = { id, source: SOURCE, window: { since: '2090-01-08T16:00:00.000Z', until: '2090-01-09T16:00:00.000Z' }, publishedAt: now.toISOString(), matchingRule:'youtube-quality-v2', coverage: 'observed-article-window', upstreamSnapshotConsistent: false, terms: aggregateTerms([{ id: '1', media: 'cna', publishedAt: '2090-01-09T00:00:00.000Z', tags: ['台灣'] }]) };
    await db.execute('INSERT INTO ts_vocabulary_runs(id,window_since,window_until,status,snapshot) VALUES(?,?,?,?,?)', [id, snapshot.window!.since, snapshot.window!.until, 'published', JSON.stringify(snapshot)]);
    await db.execute('INSERT INTO ts_vocabulary_current(source,run_id) VALUES(?,?) ON DUPLICATE KEY UPDATE run_id=VALUES(run_id)', [SOURCE, id]);
  };
  const add = async (offset: number, publishedAt: string, videoId = 'Recent' + String(offset).padStart(5, '0')) => {
    await db.execute('INSERT INTO urt_video(pk,ctime,mtime,u_id,id,publishedAt,channelId,title,thumbnails,channelTitle,playlistId,position,videoId,description) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)', [base + offset, '2000-01-01 00:00:00', '2000-01-01 00:00:00', 1, videoId, publishedAt, 'UC-test', '台灣新聞', '', 'test', '', 0, videoId, '']);
  };
  const run: Fixture['run'] = (patch = {}, at = now, connection = db, clock) => withWriterLock(connection, VIDEO_EVIDENCE_JOB, check => continueRecentMatching(connection, { ...input, ...patch }, at, check, clock));
  try { await publish(version); await work({ db, version, base, publish, add, run }); }
  finally {
    await db.execute('DELETE FROM urt_video WHERE pk>=? AND pk<?', [base, base + 100]);
    for (const id of versions) {await db.execute("DELETE FROM ts_job_runs WHERE job_key=? AND JSON_UNQUOTE(JSON_EXTRACT(result,'$.vocabularyVersion'))=?",[VIDEO_QUALITY_JOB,id]);await db.execute('DELETE FROM ts_video_tag_matches WHERE vocabulary_version=?', [id]);}
    if (previous[0]) await db.execute('UPDATE ts_vocabulary_current SET run_id=? WHERE source=?', [previous[0].run_id, SOURCE]);
    else await db.execute('DELETE FROM ts_vocabulary_current WHERE source=?', [SOURCE]);
    for (const id of versions) await db.execute('DELETE FROM ts_vocabulary_runs WHERE id=?', [id]);
    await db.execute('DELETE FROM ts_job_runs WHERE job_key=?', [RECENT_VIDEO_EVIDENCE_JOB]);
    for (const row of saved) await db.execute('INSERT INTO ts_job_runs(job_key,execution_key,status,result) VALUES(?,?,?,?)', [RECENT_VIDEO_EVIDENCE_JOB, row.execution_key, row.status, row.result]);
    await db.end();
  }
}
const dbIt = it.skipIf(process.env.JOBS_DB_TEST !== '1');
dbIt('rule upgrade restarts old continuation without resetting its consumed daily budget',async()=>fixture(async({db,add,run,version,base})=>{
 await add(1,'2090-01-09 10:00:00');await add(2,'2090-01-09 11:00:00');
 const first=await run({limit:1});expect(first.budget?.reserved).toBe(1);
 const state={...first.checkpoint!,schemaVersion:1,ruleVersion:undefined,windowFrom:'2090-01-03 12:00:00'};state.generation=createHash('sha256').update(JSON.stringify([state.vocabularyVersion,state.windowFrom,state.windowUntil])).digest('hex');
 await db.execute('UPDATE ts_job_runs SET result=? WHERE job_key=? AND execution_key=?',[JSON.stringify(state),RECENT_VIDEO_EVIDENCE_JOB,RECENT_CHECKPOINT]);
 await db.execute("UPDATE ts_video_tag_matches SET rule_version='exact-text-v1' WHERE vocabulary_version=?",[version]);
 const second=await run({limit:1});expect(second.action).toBe('new-rule');expect(second.results).toMatchObject([{pk:base+2,status:'written'}]);expect(second.budget?.reserved).toBe(2);expect(second.checkpoint?.processed).toBe(1);
}));
dbIt('persists publication/tie cursors across batches, bounds Taipei timestamps and ignores old mtime', async () => fixture(async ({ db, add, run, base }) => {
  await add(1, '2089-12-26 12:00:00'); await add(2, '2090-01-09 10:00:00'); await add(3, '2090-01-09 10:00:00');
  await add(4, '2089-12-26 11:59:59'); await add(5, '2090-01-10 12:00:00');
  const preview = await run({ execute: false });
  expect(preview.results?.map(r => r.pk)).toEqual([base + 3, base + 2]);
  const [journals] = await db.query<RowDataPacket[]>('SELECT * FROM ts_job_runs WHERE job_key=?', [RECENT_VIDEO_EVIDENCE_JOB]); expect(journals).toHaveLength(0);
  const first = await run(); expect(first.status).toBe('incomplete'); expect(first.checkpoint?.cursor).toEqual({ publishedAt: '2090-01-09 10:00:00', pk: base + 2 });
  const second = await run({}, new Date(+now + 60000)); expect(second.status).toBe('complete'); expect(second.results?.map(r => r.pk)).toEqual([base + 1]); expect(second.window).toEqual(first.window); expect(second.budget?.reserved).toBe(3);
  const idle = await run({}, new Date(+now + 120000)); expect(idle.status).toBe('up-to-date'); expect(idle.processed).toBe(0); expect(idle.budget?.reserved).toBe(3);
}));
dbIt('new published vocabulary restarts the full window and shares an immutable daily budget', async () => fixture(async ({ add, run, publish, version, base }) => {
  await add(1, '2090-01-09 10:00:00'); await add(2, '2090-01-09 11:00:00'); await add(3, '2090-01-09 12:00:00');
  const first = await run({ limit: 1, dailyLimit: 3 }); expect(first.results?.[0]?.pk).toBe(base + 3);
  await publish(version + '_new');
  const second = await run({ limit: 1, dailyLimit: 20000 }); expect(second.action).toBe('new-vocabulary'); expect(second.results?.[0]?.pk).toBe(base + 3); expect(second.budget?.limit).toBe(3);
  const third = await run({ limit: 1, dailyLimit: 20000 }); expect(third.status).toBe('daily-budget-exhausted'); expect(third.results?.[0]?.pk).toBe(base + 2);
  const blocked = await run({ dailyLimit: 20000 }); expect(blocked.status).toBe('daily-budget-exhausted'); expect(blocked.processed).toBe(0);
  const nextDay = await run({ dailyLimit: 20000 }, new Date('2090-01-10T16:00:00.000Z')); expect(nextDay.status).toBe('complete'); expect(nextDay.window).toEqual(second.window); expect(nextDay.budget?.reserved).toBe(1); expect(nextDay.results?.[0]?.pk).toBe(base + 1);
}));
dbIt('repairs a rebuilt video with identical text once and restores API freshness', async () => fixture(async ({ db, add, run, version, base }) => {
  const videoId = 'Rebuilt0001', publishedAt = '2090-01-09 10:00:00';
  const dialect = new MySqlDialect();
  const evidence = () => videoTagEvidence({
    async rows<T extends Row>(query: SQL) {
      const { sql, params } = dialect.sqlToQuery(query);
      const [rows] = await db.query<(RowDataPacket & T)[]>(sql, params);
      return rows;
    },
    async close() {},
  }, videoId);
  await add(1, publishedAt, videoId);
  expect((await run()).budget?.reserved).toBe(1);
  const original = await evidence();
  expect(original).toMatchObject({ status: 'matched', version, rows: [{ term: '台灣' }] });

  await db.execute('DELETE FROM urt_video WHERE pk=?', [base + 1]);
  await add(2, publishedAt, videoId);
  expect((await evidence()).status).toBe('stale');
  const repaired = await run({}, new Date(+now + 10 * 60_000));
  expect(repaired).toMatchObject({ action: 'new-window', status: 'complete', results: [{ pk: base + 2, count: 1 }], budget: { reserved: 2 } });
  expect(await evidence()).toMatchObject({ status: 'matched', version, rows: original.rows });
  for (const minutes of [20, 30]) {
    const idle = await run({}, new Date(+now + minutes * 60_000));
    expect(idle).toMatchObject({ action: 'new-window', status: 'complete', processed: 0, budget: { reserved: 2 } });
  }
}));
dbIt('does not let older duplicate source copies overwrite current evidence and preserves byte-exact IDs', async () => fixture(async ({ db, add, run, version, base }) => {
  // Source clones may contain duplicate identities; this connection-local table
  // models them without changing the shared fixture's unique source index.
  const [definition] = await db.query<RowDataPacket[]>('SHOW CREATE TABLE urt_video');
  await db.query(String(definition[0]!['Create Table']).replace('CREATE TABLE', 'CREATE TEMPORARY TABLE'));
  await db.query('ALTER TABLE urt_video DROP INDEX videoId');
  await add(1, '2090-01-09 10:00:00', 'DuPlic00001'); await add(2, '2090-01-09 10:00:00', 'DuPlic00001'); await add(3, '2090-01-09 10:00:00', 'duplic00001');
  const result = await run({ limit: 10 }); expect(result.results?.map(r => r.pk)).toEqual([base + 3, base + 2]);
  const [rows] = await db.query<RowDataPacket[]>('SELECT video_id,source_pk FROM ts_video_tag_matches WHERE vocabulary_version=? ORDER BY BINARY video_id', [version]); expect(rows.map(r => [r.video_id, Number(r.source_pk)])).toEqual([['DuPlic00001', base + 2], ['duplic00001', base + 3]]);
  // A higher PK wins even if it was published on an earlier day. Neither
  // superseded copy may become a candidate again on subsequent sweeps.
  await add(4, '2090-01-07 10:00:00', 'DuPlic00001');
  const repaired = await run({ limit: 1 }, new Date(+now + 10 * 60_000));
  expect(repaired).toMatchObject({ status: 'complete', results: [{ pk: base + 4, status: 'unchanged' }], budget: { reserved: 3 } });
  for (const minutes of [20, 30]) {
    const idle = await run({}, new Date(+now + minutes * 60_000));
    expect(idle).toMatchObject({ action: 'new-window', status: 'complete', processed: 0, budget: { reserved: 3 } });
  }
  const [latest] = await db.query<RowDataPacket[]>('SELECT source_pk FROM ts_video_tag_matches WHERE vocabulary_version=? AND video_id=?', [version, 'DuPlic00001']);
  expect(Number(latest[0]?.source_pk)).toBe(base + 4);
}));
dbIt('resumes after an evidence failure without skipping rows or refunding reserved work', async () => fixture(async ({ db, add, run, base }) => {
  await add(1, '2090-01-09 10:00:00'); await add(2, '2090-01-09 11:00:00'); await add(3, '2090-01-09 12:00:00');
  let failed = false;
  const faulty = new Proxy(db, { get(target, key) { if (key === 'execute') return async (sql: string, params: unknown[]) => { if (!failed && sql.startsWith('INSERT INTO ts_video_tag_matches') && params[2] === base + 2) { failed = true; throw new Error('injected evidence failure'); } return target.execute(sql, params as never); }; const value = Reflect.get(target, key); return typeof value === 'function' ? value.bind(target) : value; } });
  await expect(run({}, now, faulty)).rejects.toThrow('injected');
  const [rows] = await db.query<RowDataPacket[]>('SELECT result FROM ts_job_runs WHERE job_key=? AND execution_key=?', [RECENT_VIDEO_EVIDENCE_JOB, RECENT_CHECKPOINT]); const state = parseRecentCheckpoint(rows[0]!.result); expect(state.cursor?.pk).toBe(base + 3);
  const retry = await run(); expect(retry.results?.map(r => r.pk)).toEqual([base + 2, base + 1]); expect(retry.budget?.reserved).toBe(4); expect(retry.status).toBe('complete');
}));
dbIt('does not continue charged work across Taipei midnight and advances malformed identities safely', async () => fixture(async ({ add, run, base }) => {
  await add(1, '2090-01-09 10:00:00'); await add(2, '2090-01-09 11:00:00', 'invalid-id');
  const at = new Date('2090-01-10T15:59:59.000Z'); let calls = 0;
  const first = await run({}, at, undefined, () => ++calls === 1 ? at : new Date('2090-01-10T16:00:00.000Z'));
  expect(first.status).toBe('day-boundary'); expect(first.results).toEqual([{ pk: base + 2, status: 'invalid', count: 0,reason:'invalid-matching-input' }]); expect(first.budget?.reserved).toBe(2);
  const second = await run({}, new Date('2090-01-10T16:00:00.000Z')); expect(second.results?.[0]?.pk).toBe(base + 1); expect(second.budget?.reserved).toBe(1); expect(second.checkpoint?.invalid).toBe(1);
}));
dbIt('retains a no-vocabulary waiting state without creating journals or false completion', async () => fixture(async ({ db, run }) => {
  await db.execute('DELETE FROM ts_vocabulary_current WHERE source=?', [SOURCE]); const result = await run(); expect(result.status).toBe('awaiting-vocabulary'); const [rows] = await db.query<RowDataPacket[]>('SELECT * FROM ts_job_runs WHERE job_key=?', [RECENT_VIDEO_EVIDENCE_JOB]); expect(rows).toHaveLength(0);
}));
dbIt('records empty-window completion and refreshes only at a later eligible sweep', async () => fixture(async ({ add, run }) => {
  const empty = await run(); expect(empty.status).toBe('complete'); expect(empty.processed).toBe(0); expect(empty.budget?.reserved).toBe(0);
  await add(1, '2090-01-10 12:01:00');
  expect((await run({}, new Date(+now + 60000))).status).toBe('up-to-date');
  const refreshed = await run({}, new Date(+now + 6 * 3600000)); expect(refreshed.action).toBe('new-window'); expect(refreshed.processed).toBe(1);
}));
dbIt('refreshed windows skip current markers and charge only new or edited videos', async () => fixture(async ({ db, add, run, base }) => {
  await add(1, '2090-01-09 10:00:00'); await add(2, '2090-01-09 11:00:00');
  // A current Node fingerprint containing both a literal escape and a control must still skip the budget.
  await db.execute('UPDATE urt_video SET description=? WHERE pk=?', ['\\u000B 台灣🎬\u000b', base + 2]);
  expect((await run({ limit: 10 })).status).toBe('complete');
  await add(3, '2090-01-10 11:00:00');
  await db.execute('UPDATE urt_video SET title=? WHERE pk=?', ['台灣新聞更新', base + 1]);
  const refreshed = await run({ limit: 10 }, new Date(+now + 10 * 60_000));
  expect(refreshed.action).toBe('new-window'); expect(refreshed.status).toBe('complete');
  expect(refreshed.results?.map(r => [r.pk, r.status])).toEqual([[base + 3, 'written'], [base + 1, 'written']]);
  expect(refreshed.budget?.reserved).toBe(4);
  const idle = await run({ limit: 10 }, new Date(+now + 20 * 60_000));
  expect(idle.action).toBe('new-window'); expect(idle.processed).toBe(0); expect(idle.budget?.reserved).toBe(4);
}));
dbIt('fails closed on corrupt journals without changing evidence or the daily reservation', async () => fixture(async ({ db, add, run }) => {
  await add(1, '2090-01-09 10:00:00'); await run();
  for (const key of [RECENT_CHECKPOINT, 'recent-budget-2090-01-10']) {
    const [before] = await db.query<RowDataPacket[]>('SELECT result FROM ts_job_runs WHERE job_key=? AND execution_key=?', [RECENT_VIDEO_EVIDENCE_JOB, key]);
    await db.execute('UPDATE ts_job_runs SET result=? WHERE job_key=? AND execution_key=?', ['{}', RECENT_VIDEO_EVIDENCE_JOB, key]);
    await expect(run()).rejects.toThrow('Invalid recent matching');
    await db.execute('UPDATE ts_job_runs SET result=? WHERE job_key=? AND execution_key=?', [before[0]!.result, RECENT_VIDEO_EVIDENCE_JOB, key]);
  }
  expect((await run()).budget?.reserved).toBe(1);
}));
dbIt('shares the one-off writer lock so both matchers cannot publish concurrently', async () => fixture(async ({ db, run }) => {
  const contender = await connectDatabase(isolatedTestEnv());
  try {
    await withWriterLock(db, VIDEO_EVIDENCE_JOB, async () => {
      await expect(run({}, now, contender)).rejects.toThrow('Another TypeScript writer');
    });
    expect((await run({}, now, contender)).status).toBe('complete');
  } finally { await contender.end(); }
}));
it('isolates candidate checkpoints while sharing the ordinary daily reservation and immutable cap',async()=>{
 const seen:Array<{query:string;params:unknown[]}>=[],writes:Array<unknown[]>=[];
 const snapshot={id:'candidate-v2',source:SOURCE,terms:[],matchingRule:'youtube-quality-v2'};
 const db={query:async(query:string,params:unknown[])=>{
  seen.push({query,params});
  if(query.includes('SELECT snapshot'))return [[{snapshot:JSON.stringify(snapshot)}]];
  if(params.includes('recent-budget-2090-01-10'))return [[{status:'reserved',result:JSON.stringify({schemaVersion:1,date:'2090-01-10',limit:20,reserved:20})}]];
  return [[]];
 },execute:async(_query:string,params:unknown[])=>{writes.push(params);return [{}];}} as unknown as Connection;
 const result=await continueRecentMatching(db,{...input,version:snapshot.id,dailyLimit:50000},now,async()=>{});
 expect(result.status).toBe('daily-budget-exhausted');expect(result.budget).toMatchObject({limit:20,reserved:20,remaining:0});
 expect(seen.some(r=>r.query.includes('ts_vocabulary_current'))).toBe(false);
 expect(seen.some(r=>r.params.includes(recentCheckpointKey(snapshot.id)))).toBe(true);
 expect(seen.some(r=>r.params.includes(RECENT_CHECKPOINT))).toBe(false);
 expect(writes).toHaveLength(1);expect(writes[0]?.[1]).toBe(recentCheckpointKey(snapshot.id));
 expect(recentCheckpointKey()).toBe(RECENT_CHECKPOINT);expect(recentCheckpointKey('other')).not.toBe(recentCheckpointKey(snapshot.id));
});

it('scans sparse windows in contiguous one-day statements, keeping the 5s deadline', async () => {
  const slices: string[][] = [], statements: string[] = [];
  const snapshot = { id: 'candidate', source: SOURCE, terms: [], matchingRule: 'youtube-quality-v2' };
  const db = { query: async (sql: string, params: string[]) => {
    if (sql.includes('SELECT snapshot')) return [[{ snapshot: JSON.stringify(snapshot) }]];
    if (sql.includes('FROM urt_video v')) {
      statements.push(sql);
      const [from, until] = params;
      expect(Date.parse(until + 'Z') - Date.parse(from + 'Z')).toBe(86400000);
      if (slices.length) expect(until).toBe(slices.at(-1)![0]);
      slices.push([from, until]);
    }
    return [[]];
  } } as unknown as Connection;
  const result = await continueRecentMatching(db, { ...input, execute: false, version: snapshot.id }, now, async () => {});
  expect(result.status).toBe('complete');
  expect(slices).toHaveLength(15);
  for (const statement of statements) {
    expect(statement).toContain('SET STATEMENT max_statement_time=5 FOR');
    expect(statement).toMatch(/\bm\.source_pk\s*=\s*v\.pk\b/);
  }
  expect(slices[0][1]).toBe('2090-01-10 12:00:00');
  expect(slices.at(-1)![0]).toBe('2089-12-26 12:00:00');
});

function candidateFixture(scan: (from: string, until: string, limit: number) => unknown[]) {
  const snapshot = { id: 'candidate-timeout', source: SOURCE, terms: [], matchingRule: 'youtube-quality-v2' };
  const db = { query: async (sql: string, params: unknown[]) => {
    if (sql.includes('SELECT snapshot')) return [[{ snapshot: JSON.stringify(snapshot) }]];
    if (sql.includes('FROM urt_video v')) return [scan(String(params[0]), String(params[1]), Number(params.at(-1)))];
    return [[]];
  } } as unknown as Connection;
  return continueRecentMatching(db, { ...input, execute: false, version: snapshot.id }, now, async () => {});
}

it('splits only the slow day, scanning newest first and sharing one lookahead', async () => {
  const slices: unknown[][] = [];
  const result = await candidateFixture((from, until, limit) => {
    slices.push([from, until, limit]);
    if (slices.length === 1) throw { errno: 1969, sqlState: '70100' };
    if (slices.length === 2) return [{ pk: 3, publishedAt: from }];
    return [{ pk: 2, publishedAt: from }, { pk: 1, publishedAt: from }];
  });
  expect(slices).toEqual([
    ['2090-01-09 12:00:00', '2090-01-10 12:00:00', 3],
    ['2090-01-10 00:00:00', '2090-01-10 12:00:00', 3],
    ['2090-01-09 12:00:00', '2090-01-10 00:00:00', 2],
  ]);
  expect(result.status).toBe('incomplete');
  expect(result.results.map(row => row.pk)).toEqual([3, 2]);
});

it('bounds timeout splits across the entire batch and keeps other errors terminal', async () => {
  for (const [errno, expected] of [[1969, 5], [1213, 1]]) {
    let attempts = 0;
    const error = await candidateFixture(() => {
      attempts++;
      throw Object.assign(new Error('sensitive input'), { errno, sqlState: '70100', sql: 'sensitive SQL' });
    }).catch(e => e);
    expect(attempts).toBe(expected);
    expect(error).toMatchObject({ stage: 'recent-candidates', errno, sqlState: '70100' });
    expect(error.stack + JSON.stringify(error)).not.toContain('sensitive');
  }
  let scans = 0;
  await expect(candidateFixture((from, until) => {
    scans++;
    if (Date.parse(until + 'Z') - Date.parse(from + 'Z') === 86_400_000) throw { errno: 1969 };
    return [];
  })).rejects.toMatchObject({ errno: 1969 });
  expect(scans).toBe(5 * 3 + 1); // Five recovered days, then fail without further retries.
});

dbIt('resumes ties on a day boundary and looks ahead across empty days without charging the extra row', async () => fixture(async ({ add, run, base }) => {
  await add(1, '2089-12-26 12:00:00');
  await add(2, '2090-01-05 11:59:59');
  await add(3, '2090-01-05 12:00:00');
  await add(4, '2090-01-05 12:00:00');
  await add(5, '2090-01-10 11:59:59');
  const first = await run();
  expect(first.results.map(row => row.pk)).toEqual([base + 5, base + 4]);
  expect(first.status).toBe('incomplete');
  expect(first.budget?.reserved).toBe(2);
  const second = await run();
  expect(second.results.map(row => row.pk)).toEqual([base + 3, base + 2]);
  expect(second.status).toBe('incomplete');
  const last = await run();
  expect(last.results.map(row => row.pk)).toEqual([base + 1]);
  expect(last.status).toBe('complete');
  expect(last.budget?.reserved).toBe(5);
}));

dbIt('resumes after a MariaDB timeout without rereading newer videos or double charging ties', async () => fixture(async ({ db, add, run, base }) => {
  await add(1, '2090-01-09 13:00:00');
  await add(2, '2090-01-09 13:00:00');
  const first = await run({ limit: 1 });
  expect(first.results.map(r => r.pk)).toEqual([base + 2]);
  expect(first.status).toBe('incomplete');
  // This late arrival ahead of the cursor belongs to the next window.
  await add(3, '2090-01-10 11:00:00');
  const ranges: string[][] = [];
  const resumed = new Proxy(db, { get(target, key) {
    if (key === 'query') return async (query: string, params: unknown[]) => {
      if (query.includes('FROM urt_video v')) {
        ranges.push([String(params[0]), String(params[1])]);
        if (ranges.length === 1) return target.query('SET STATEMENT max_statement_time=0.01 FOR SELECT SLEEP(0.2)');
      }
      return target.query(query, params as never);
    };
    const value = Reflect.get(target, key);
    return typeof value === 'function' ? value.bind(target) : value;
  } });
  const second = await run({ limit: 1 }, new Date(+now + 60_000), resumed);
  expect(second.results.map(r => r.pk)).toEqual([base + 1]);
  expect(second.status).toBe('complete');
  expect(second.budget?.reserved).toBe(2);
  expect(ranges.slice(0, 3)).toEqual([
    ['2090-01-09 12:00:00', '2090-01-10 12:00:00'],
    ['2090-01-09 12:00:00', '2090-01-10 00:00:00'],
    ['2090-01-08 12:00:00', '2090-01-09 12:00:00'],
  ]);
}));
