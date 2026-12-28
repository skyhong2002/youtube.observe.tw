import type { Redis } from 'ioredis';

// Never propagate the Redis reply, command arguments or connection details.
export function redisRejection(error: unknown) {
  if (!(error instanceof Error)) return;
  for (const code of ['OOM', 'MISCONF', 'READONLY'] as const) {
    if (error.message.startsWith(code + ' ')) return code;
  }
}

function counter(value: string | undefined) {
  return value !== undefined && /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : null;
}

/** One sampler per scheduler process. Reads only after the cycle's writes, even on idle ticks. */
export function redisCapacityMonitor() {
  let nextSample = 0;
  let previousOOM: number | null = null;
  return async (redis: Pick<Redis, 'info'>, now: number) => {
    if (now < nextSample) return;
    nextSample = now + 60_000;
    const event = 'scheduler-redis-capacity';
    try {
      const info = await redis.info('memory', 'errorstats');
      const used = counter(/^used_memory:(.*)$/m.exec(info)?.[1]);
      const excluded = counter(/^mem_not_counted_for_evict:(.*)$/m.exec(info)?.[1]);
      const limitBytes = counter(/^maxmemory:(.*)$/m.exec(info)?.[1]);
      // Redis omits the OOM line until the first rejection. An absent section is unknown.
      const oom = /^errorstat_OOM:(.*)$/m.exec(info);
      const total = oom ? counter(/^count=(\d+)$/.exec(oom[1]!)?.[1]) : /^# Errorstats$/m.test(info) ? 0 : null;
      const oomDelta = total !== null && previousOOM !== null && total >= previousOOM ? total - previousOOM : null;
      previousOOM = total;
      const countedBytes = used !== null && excluded !== null && used >= excluded ? used - excluded : null;
      const ratio = countedBytes !== null && limitBytes ? countedBytes / limitBytes : null;
      const level = (oomDelta ?? 0) > 0 || (ratio !== null && ratio >= 0.9) ? 'critical'
        : ratio !== null && ratio >= 0.8 ? 'warning'
        : ratio === null || total === null ? 'unknown' : 'ok';
      return { event, level, countedBytes, limitBytes, oomTotal: total, oomDelta };
    } catch {
      // ACL restrictions or failed probes must not invalidate a completed schedule tick.
      return { event, level: 'unknown', countedBytes: null, limitBytes: null, oomTotal: null, oomDelta: null };
    }
  };
}
