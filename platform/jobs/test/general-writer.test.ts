import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { planSchedules, readScheduleConfig, runScheduleCycle, tickSchedules } from '../src/scheduler.js';
import { enqueueWorkflow, startWorker } from '../src/worker.js';
import { refreshHourlySource } from '../src/ai-hourly-source.js';
import { executeYoutubeWorkflow } from '../src/youtube-cli.js';

const mock = vi.hoisted(() => ({ connect: vi.fn(), worker: vi.fn(), added: vi.fn(), shutdown: new AbortController() }));
vi.mock('../src/database.js', async original => ({
  ...await original<typeof import('../src/database.js')>(), connectDatabase: mock.connect,
}));
vi.mock('ioredis', () => ({ Redis: class { on() {} async quit() {} async eval() { return 2; } } }));
vi.mock('bullmq', () => ({ Worker: class { constructor(...args: unknown[]) { mock.worker(...args); } async close() {} }, Queue: class {
  async getJob() {}
  async close() {}
  async add(name: string, data: unknown, opts: {jobId:string}) {
    mock.added({ name, data, opts, id: opts.jobId, timestamp: Date.now() });
    return { id: opts.jobId, data, getState: async () => 'waiting' };
  }
} }));
vi.mock('../../shared/shutdown.js', () => ({ workflowShutdownSignal: () => mock.shutdown.signal }));

const general = 'youtube.channels.videos.general';
const busy = 'Another TypeScript writer holds this workflow';
const at = new Date('2026-12-30T03:10:00+08:00');
const env = {
  APP_ENV: 'test', TS_QUEUE_MODE: 'batch', TS_WORKER_BATCH: 'youtube-source',
  TS_SCHEDULER_ENABLED: 'true', TS_INGESTION_ENABLED: 'true', TS_INGESTION_OWNERS: general,
  YOUTUBE_API_KEY: 'synthetic', INGESTION_YOUTUBE_DAILY_QUOTA_BUDGET: '7',
};
const slot = async (batch: number, name: string) => {
  const config = await readScheduleConfig(fileURLToPath(new URL(`../../runtime/schedules.batch${batch}.json`, import.meta.url)));
  return planSchedules(config, at, 1).find(run => run.workflow === name)!;
};
function barrier() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}
const run = await slot(2, general);
const job = {
  name: general, data: run.input, opts: { scheduledGeneral: true }, timestamp: at.getTime() + 15000,
  id: createHash('sha256').update(JSON.stringify([general, run.runId])).digest('hex'),
};
async function consume(input = job, settings: NodeJS.ProcessEnv = env) {
  const worker = startWorker(settings);
  const processJob = mock.worker.mock.calls.at(-1)![1] as (job: unknown) => Promise<unknown>;
  return processJob(input).finally(() => worker.close());
}
const fetchPage = vi.fn(async () => Response.json({ items: [] }));
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'performance'], now: at });
  mock.shutdown = new AbortController();
  vi.stubGlobal('fetch', fetchPage);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.clearAllMocks(); mock.connect.mockReset(); });

/** Each synthetic session records the real lock and ledger SQL separately. */
function session(acquire: (seconds: number) => Promise<unknown>, owned = () => 1, legacy?: () => void) {
  let legacyOwner: unknown;
  const waits: number[] = [], timeouts: number[] = [], keys: unknown[] = [], writes: string[] = [], charges: unknown[][] = [];
  const release = vi.fn(), end = vi.fn(), destroy = vi.fn();
  const query = async (q: string | { sql: string; timeout: number }, params: unknown[]) => {
    const sql = typeof q === 'string' ? q : q.sql;
    if (typeof q !== 'string') timeouts.push(q.timeout);
    if (sql.includes('GET_LOCK(')) {
      const seconds = Number(/GET_LOCK\(\?, (\d+)\)/.exec(sql)?.[1] ?? params[1]);
      waits.push(seconds);
      keys.push(params[0]);
      if (seconds > 0) expect(q).toMatchObject({ timeout: 2000 });
      return [[{ acquired: await acquire(seconds) }]];
    }
    if (sql.includes('IS_USED_LOCK(?) = CONNECTION_ID()')) {
      expect(params[0]).toBe(keys[0]);
      return [[{ owned: owned() }]];
    }
    if (sql.includes('RELEASE_LOCK')) { release(params[0]); return [[]]; }
    if (sql.includes('FROM urt_channel c')) return [[{ u_id: 1, uploads: 'fixture' }]];
    if (legacy && sql.includes('FROM cache_locks')) {
      legacy();
      return [[{ owner: legacyOwner, expiration: Date.now() / 1000 + 900 }]];
    }
    if (sql.includes('FROM cache_locks') || sql.includes('SELECT provider,google_exhausted_at')) return [[]];
    if (sql.startsWith('SELECT * FROM `urt_video`') || sql.startsWith('SELECT * FROM `urt_video_schedule`')) return [[]];
    throw Error('Unexpected query');
  };
  const execute = vi.fn(async (sql: string, params: unknown[]) => {
    if (sql.startsWith('INSERT IGNORE INTO cache_locks')) legacyOwner = params[1];
    writes.push(sql);
    if (sql.startsWith('UPDATE ingestion_youtube_quota_daily')) charges.push(params);
    return [{ affectedRows: 1 }];
  });
  mock.connect.mockResolvedValueOnce({ query, execute, end, destroy });
  return { waits, timeouts, keys, writes, charges, execute, release, end, destroy };
}

it('03:10 general waits once for a synthetic hourly owner, then charges and fetches once', async () => {
  const hourly = await slot(5, 'ai.hourly');
  expect(hourly.scheduledAt).toBe(run.scheduledAt);
  expect(run.runId).toBe('schedule-' + createHash('sha256').update(JSON.stringify([run.schedule, at.toISOString()])).digest('hex'));
  expect(hourly.input.options.from).toBe('2026-12-30 02:00:00');
  const held = barrier(), free = barrier(), contended = barrier();
  const owner = session(async () => 1);
  owner.release.mockImplementation(() => free.resolve());
  fetchPage.mockImplementationOnce(async () => { held.resolve(); await contended.promise; return Response.json({ items: [] }); });
  const source = refreshHourlySource(String(hourly.input.options.from), true, { ...env, TS_WORKER_BATCH: 'ai-hourly' }, true,
    { maxResults: 50, maxPages: 1, maxApiAttempts: 1 });
  await held.promise;
  const generalDb = session(async seconds => {
    expect(owner.release).not.toHaveBeenCalled();
    expect(generalDb.writes).toEqual([]);
    expect(fetchPage).toHaveBeenCalledTimes(1); // Only the owner.
    contended.resolve();
    if (seconds === 0) return 0;
    await free.promise;
    return 1;
  });
  const result = await consume().catch((error: Error) => error);
  expect((await source).details.apiAttempts).toBe(1);
  expect(owner.waits).toEqual([0]);
  expect(generalDb.keys).toEqual(owner.keys);
  expect(owner.release).toHaveBeenCalledExactlyOnceWith(owner.keys[0]);
  expect(generalDb.end).toHaveBeenCalledTimes(1);
  if (result instanceof Error) {
    expect(generalDb.waits).toEqual([0]);
    expect(generalDb.writes).toEqual([]);
    expect(generalDb.release).not.toHaveBeenCalled();
    expect(fetchPage).toHaveBeenCalledTimes(1);
    throw result;
  }
  expect(result).toMatchObject({ selected: 1, apiAttempts: 1, skipped: [] });
  expect(generalDb.waits).toEqual([1]);
  expect(generalDb.writes.filter(sql => sql.startsWith('INSERT INTO ts_job_runs'))).toHaveLength(1);
  expect(generalDb.charges).toEqual([[1, '2026-12-29', 'youtube_data_api_v3', 1, 7]]);
  expect(fetchPage).toHaveBeenCalledTimes(2);
  expect(owner.release.mock.invocationCallOrder[0]).toBeLessThan(generalDb.execute.mock.invocationCallOrder[0]!);
  expect(generalDb.execute.mock.invocationCallOrder[0]).toBeLessThan(fetchPage.mock.invocationCallOrder[1]!);
  expect(fetchPage.mock.invocationCallOrder[1]).toBeLessThan(generalDb.release.mock.invocationCallOrder[0]!);
  expect(generalDb.release).toHaveBeenCalledExactlyOnceWith(owner.keys[0]);
});

it.each([0, null, undefined, true])('fails closed on GET_LOCK result %s without writing, charging or unlocking', async value => {
  const db = session(async () => value);
  await expect(consume()).rejects.toThrow(value === 0 ? busy : 'Writer lock acquisition failed');
  expect(db.waits).toEqual([1]);
  expect(db.writes).toEqual([]);
  expect(db.release).not.toHaveBeenCalled();
  expect(db.end).toHaveBeenCalledTimes(1);
  expect(fetchPage).not.toHaveBeenCalled();
});

it('discards a session with an ambiguous driver timeout without retrying', async () => {
  const error = Object.assign(Error('query timed out'), { code: 'PROTOCOL_SEQUENCE_TIMEOUT' });
  const db = session(async () => { throw error; });
  await expect(consume()).rejects.toBe(error);
  expect(db.waits).toEqual([1]);
  expect(db.destroy).toHaveBeenCalledTimes(1);
  expect(db.release).not.toHaveBeenCalled();
  expect(db.writes).toEqual([]);
  expect(fetchPage).not.toHaveBeenCalled();
});

it.each(['before', 'waiting', 'verifying'])('stops on shutdown %s without entering the legacy lock or work', async phase => {
  const abort = () => mock.shutdown.abort(Error('shutting down'));
  if (phase === 'before') abort();
  const db = session(async () => { if (phase === 'waiting') abort(); return 1; },
    () => { if (phase === 'verifying') abort(); return 1; });
  await expect(consume(job, { ...env, TS_LARAVEL_LOCK_STORE: 'database', TS_LARAVEL_CACHE_PREFIX: '' })).rejects.toThrow('shutting down');
  expect(db.waits).toEqual(phase === 'before' ? [] : [1]);
  expect(db.release).toHaveBeenCalledTimes(phase === 'before' ? 0 : 1);
  expect(db.writes).toEqual([]);
  expect(fetchPage).not.toHaveBeenCalled();
});

it.each([1, 3])('rejects ownership loss on check %i before any API attempt', async failedCheck => {
  let checks = 0;
  const db = session(async () => '1', () => ++checks < failedCheck ? 1 : 0);
  await expect(consume()).rejects.toThrow('Writer ownership lost');
  expect(db.waits).toEqual([1]);
  if (failedCheck === 1) expect(db.writes).toEqual([]);
  expect(db.charges).toEqual([]);
  expect(fetchPage).not.toHaveBeenCalled();
  expect(db.release).toHaveBeenCalledExactlyOnceWith(db.keys[0]);
});

it('keeps the separate Laravel owner check and releases only the TS grant on refusal', async () => {
  const db = session(async () => 1);
  await expect(consume(job, { ...env, TS_LARAVEL_LOCK_STORE: 'database', TS_LARAVEL_CACHE_PREFIX: '' })).rejects.toThrow('Laravel command lock not owned');
  expect(db.writes.every(sql => sql.includes('cache_locks'))).toBe(true);
  expect(db.release).toHaveBeenCalledExactlyOnceWith(db.keys[0]);
  expect(fetchPage).not.toHaveBeenCalled();
});

it('does not replay a matching busy message from a failure after the API call', async () => {
  const db = session(async () => 1);
  const execute = db.execute.getMockImplementation()!;
  db.execute.mockImplementation(async (sql, params) => {
    if (sql.startsWith('UPDATE ts_job_runs') && params[0] === 'completed') throw Error(busy);
    return execute(sql, params);
  });
  await expect(consume()).rejects.toThrow(busy);
  expect(mock.connect).toHaveBeenCalledTimes(1);
  expect(db.waits).toEqual([1]);
  expect(db.charges).toHaveLength(1);
  expect(fetchPage).toHaveBeenCalledTimes(1);
  expect(db.release).toHaveBeenCalledExactlyOnceWith(db.keys[0]);
});

it('keeps a denied quota or a closing Pacific window closed', async () => {
  const db = session(async () => 1);
  const execute = db.execute.getMockImplementation()!;
  db.execute.mockImplementation(async (sql, params) =>
    sql.startsWith('UPDATE ingestion_youtube_quota_daily') ? [{ affectedRows: 0 }] : execute(sql, params));
  await expect(consume()).rejects.toThrow('Workflow incomplete');
  expect(db.execute.mock.calls.at(-1)?.[1][1]).toContain('"stoppedReason":"quota-budget"');
  const closing = session(async () => { vi.setSystemTime(new Date('2026-12-30T07:59:45Z')); return 1; });
  await expect(consume()).rejects.toThrow('Workflow incomplete');
  expect(closing.execute.mock.calls.at(-1)?.[1][1]).toContain('"stoppedReason":"quota-window"');
  expect(closing.charges).toEqual([]);
  expect(fetchPage).not.toHaveBeenCalled();
});

it.each(['TS', 'Laravel', 'none'])('checks shutdown during item ownership verification before writing a video (%s)', async stage => {
  let checks = 0, renewals = 0;
  const abort = () => mock.shutdown.abort(Error('shutting down'));
  const db = session(async () => 1, () => {
    if (++checks === 4 && stage === 'TS') abort();
    return 1;
  }, () => { if (++renewals === 4 && stage === 'Laravel') abort(); });
  fetchPage.mockResolvedValueOnce(Response.json({ items: [{ id: 'PI1', snippet: {
    resourceId: { videoId: 'VideoTest01' }, publishedAt: at.toISOString(), channelId: 'UCfixture',
    title: 'Example', description: '', thumbnails: { default: { url: 'fixture.jpg' } },
    channelTitle: 'Example', playlistId: 'fixture', position: 0,
  } }] }));
  const result = consume(job, { ...env, TS_LARAVEL_LOCK_STORE: 'database', TS_LARAVEL_CACHE_PREFIX: '' });
  if (stage === 'none') {
    await expect(result).resolves.toMatchObject({ applied: [{ uId: 1, videos: 1 }] });
    expect(db.writes.filter(sql => /urt_video|urt_channel/.test(sql))).toHaveLength(3);
  } else {
    await expect(result).rejects.toThrow('shutting down');
    expect(db.writes.some(sql => /urt_video|urt_channel/.test(sql))).toBe(false);
    expect(db.execute.mock.calls.some(([sql, params]) => sql.startsWith('UPDATE ts_job_runs') && params[0] === 'failed')).toBe(true);
  }
  expect(fetchPage).toHaveBeenCalledTimes(1);
  expect(db.writes.some(sql => sql.startsWith('DELETE FROM cache_locks'))).toBe(true);
  expect(db.release).toHaveBeenCalledExactlyOnceWith(db.keys[0]);
});

it('waits only for an automatic general run, even when a manual tick uses the same ID', async () => {
  const batch = await readScheduleConfig(fileURLToPath(new URL('../../runtime/schedules.batch2.json', import.meta.url)));
  const config = { ...batch, schedules: batch.schedules.filter(s => s.workflow === general) };
  const redis = { ping: async () => 'PONG', get: async () => null, xadd: async () => {}, eval: async () => {}, quit: async () => {} };
  const connect = () => redis as unknown as ReturnType<typeof import('../src/worker.js').redisConnection>;
  // Each enqueue below models the first submission in its own empty queue.
  await runScheduleCycle(config, env, at, connect);
  await tickSchedules(config, env, at);
  await enqueueWorkflow(general, run.runId, run.input, env);
  const offSlot = new Date(at.getTime() + 120000);
  vi.setSystemTime(offSlot);
  expect((await runScheduleCycle(config, env, offSlot, connect)).runs).toEqual([]);
  const manualId = 'schedule-' + createHash('sha256').update(JSON.stringify([run.schedule, offSlot.toISOString()])).digest('hex');
  await enqueueWorkflow(general, manualId, run.input, env);
  expect(mock.added).toHaveBeenCalledTimes(4);
  const [automatic, tick, manual, nonCron] = mock.added.mock.calls.map(([entry]) => entry as typeof job);
  for (const entry of [automatic!, tick!, manual!]) expect(entry).toMatchObject({ id: job.id, data: job.data });
  vi.setSystemTime(new Date(at.getTime() + 3600000));
  const cases: [typeof job, number][] = [
    [automatic!, 1], [tick!, 0], [manual!, 0], [nonCron!, 0],
    [{ ...job, name: 'youtube.channels.videos.live' }, 0],
  ];
  for (const [input, wait] of cases) {
    const db = session(async () => 0);
    await expect(consume(input, { ...env, TS_INGESTION_OWNERS: input.name })).rejects.toThrow(busy);
    expect(db.waits).toEqual([wait]);
  }
  const cli = session(async () => 0);
  await expect(executeYoutubeWorkflow(['youtube:channels:videos', '--execute'], env)).rejects.toThrow(busy);
  expect(cli.waits).toEqual([0]);
  expect(fetchPage).not.toHaveBeenCalled();
});

it('shares one client deadline with verification and rejects even a late success', async () => {
  const db = session(async () => { vi.advanceTimersByTime(850); return 1; },
    () => { vi.advanceTimersByTime(1150); return 1; });
  await expect(consume()).rejects.toThrow('Writer acquisition deadline exceeded');
  expect(db.timeouts).toEqual([2000, 1150]);
  expect(db.writes).toEqual([]);
  expect(fetchPage).not.toHaveBeenCalled();
  expect(db.release).toHaveBeenCalledExactlyOnceWith(db.keys[0]);
});

it('retains a one-attempt cap across a transient HTTP failure without another charge or run', async () => {
  const db = session(async () => 1);
  fetchPage.mockResolvedValueOnce(Response.json({}, { status: 503 }));
  const data = { options: { ...job.data.options, 'max-api-attempts': 1 } };
  await expect(consume({ ...job, data }, { ...env, YOUTUBE_API_RETRY_DELAY_MS: '0' })).rejects.toThrow('Workflow incomplete');
  expect(db.waits).toEqual([1]);
  expect(db.charges).toHaveLength(1);
  expect(fetchPage).toHaveBeenCalledTimes(1);
  expect(db.execute.mock.calls.at(-1)?.[1][1]).toContain('"stoppedReason":"quota-budget"');
});

it('requires the exact owner and scheduler gates before touching the writer session', async () => {
  await expect(consume(job, { ...env, TS_INGESTION_OWNERS: 'youtube.videos.stats' })).rejects.toThrow('ownership');
  await expect(consume(job, { ...env, TS_SCHEDULER_ENABLED: 'false' })).rejects.toThrow('No authorized scheduled workflow');
  expect(mock.connect).not.toHaveBeenCalled();
  expect(fetchPage).not.toHaveBeenCalled();
});
