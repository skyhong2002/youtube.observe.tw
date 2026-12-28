import { expect, it, vi } from 'vitest';
import { redisCapacityMonitor } from '../src/redis-capacity.js';
import { runScheduleCycle, type ScheduleConfig } from '../src/scheduler.js';
import { QueueInputConflict, type redisConnection } from '../src/worker.js';

const info = (used: number, limit = 100, oom = 0) =>
  `# Memory\r\nused_memory:${used}\r\nmem_not_counted_for_evict:10\r\nmaxmemory:${limit}\r\n# Errorstats\r\n` +
  (oom ? `errorstat_OOM:count=${oom}\r\n` : '');

it('warns on counted memory, not AOF buffers, and reports recovery without repeating historical OOMs', async () => {
  const monitor = redisCapacityMonitor();
  const redis = { info: vi.fn().mockResolvedValue(info(89, 100, 45)) };
  expect(await monitor(redis, 0)).toMatchObject({ level: 'ok', countedBytes: 79, oomDelta: null });
  expect(await monitor(redis, 59000)).toBeUndefined();
  expect(redis.info).toHaveBeenCalledTimes(1);
  expect(redis.info).toHaveBeenCalledWith('memory', 'errorstats');
  redis.info.mockResolvedValue(info(90, 100, 45));
  expect(await monitor(redis, 60000)).toMatchObject({ level: 'warning', oomDelta: 0 });
  redis.info.mockResolvedValue(info(100, 100, 45));
  expect((await monitor(redis, 120000))?.level).toBe('critical');
  redis.info.mockResolvedValue(info(50, 100, 47));
  expect(await monitor(redis, 180000)).toMatchObject({ level: 'critical', oomDelta: 2 });
  redis.info.mockResolvedValue(info(50));
  expect(await monitor(redis, 240000)).toMatchObject({ level: 'ok', oomTotal: 0, oomDelta: null });
  expect(await monitor(redis, 300000)).toMatchObject({ level: 'ok', oomDelta: 0 });
});

it.each([info(50, 0), info(50).split('# Errorstats')[0], info(50).replace('50', 'bad'), '', info(50, 100, 1).replace('count=1', 'count=?')])(
  'does not infer safe capacity from unlimited, missing or malformed INFO', async reply => {
    expect((await redisCapacityMonitor()({ info: vi.fn().mockResolvedValue(reply) }, 0))?.level).toBe('unknown');
  });

const env = { APP_ENV: 'test', TS_INGESTION_ENABLED: 'true', TS_SCHEDULER_ENABLED: 'true', TS_INGESTION_OWNERS: 'youtube.videos.stats' };
const now = new Date('2032-01-01T00:09:00Z');
const config: ScheduleConfig = { version: 1, timezone: 'Asia/Taipei', schedules: [
  { id: 'stats', workflow: 'youtube.videos.stats', cron: '* * * * *', options: { limit: 25 } },
] };
function connection() {
  return { ping: async () => 'PONG', get: async () => String(now.getTime() / 60000 - 1),
    xadd: vi.fn(), eval: vi.fn().mockResolvedValue(1), info: vi.fn(), quit: async () => {} };
}

it('samples idle ticks and keeps progress when INFO is denied', async () => {
  const redis = connection();
  redis.info.mockRejectedValue(new Error('NOPERM private'));
  const cycle = await runScheduleCycle({ ...config, schedules: [] }, env, now, (() => redis) as unknown as typeof redisConnection, vi.fn(), redisCapacityMonitor());
  expect(cycle).toMatchObject({ ready: true, healthy: true, capacity: { level: 'unknown', oomDelta: null } });
  expect(redis.eval).toHaveBeenCalledTimes(1);
  expect(redis.xadd).not.toHaveBeenCalled();
  expect(JSON.stringify(cycle)).not.toContain('private');
});

it('labels write rejections even with PONG, preserving ambiguous IDs and withholding raw replies', async () => {
  const redis = connection();
  const enqueue = vi.fn().mockRejectedValueOnce(new Error('OOM private'))
    .mockRejectedValueOnce(new QueueInputConflict('private', 'SUBMISSION_UNOBSERVED', 'retained', 'OOM'));
  redis.xadd.mockRejectedValue(new Error('MISCONF private'));
  redis.eval.mockRejectedValue(new Error('READONLY private'));
  const cycle = await runScheduleCycle(config, env, now, (() => redis) as unknown as typeof redisConnection, enqueue);
  expect(cycle).toMatchObject({ ready: false, healthy: false, auditError: true, watermarkError: true,
    auditRejection: 'MISCONF', watermarkRejection: 'READONLY', attention: [
      { state: 'ENQUEUE_ERROR', rejection: 'OOM' },
      { state: 'SUBMISSION_UNOBSERVED', queueId: 'retained', rejection: 'OOM' },
    ] });
  expect(JSON.stringify([cycle, redis.xadd.mock.calls])).not.toContain('private');
  expect(enqueue).toHaveBeenCalledTimes(2);
});
