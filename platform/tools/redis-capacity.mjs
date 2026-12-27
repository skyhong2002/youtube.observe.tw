// Offline analysis of one Redis 7 INFO memory commandstats errorstats snapshot.
const policies = new Set([
  'noeviction', 'allkeys-lru', 'allkeys-lfu', 'allkeys-random',
  'volatile-lru', 'volatile-lfu', 'volatile-random', 'volatile-ttl',
]);

function integer(raw) {
  if (!/^\d{1,16}$/.test(raw)) return null;
  const value = Number(raw);
  return Number.isSafeInteger(value) ? value : null;
}

function counter(line, name) {
  const prefix = name + '=';
  const parts = line?.split(',').filter(part => part.startsWith(prefix));
  return parts?.length === 1 ? integer(parts[0].slice(prefix.length)) : null;
}

function summarize(info) {
  // Only accept exact INFO fields. Repeated fields can indicate mixed snapshots.
  const fields = new Map();
  for (const line of info.split(/\r?\n/)) {
    const match = /^(used_memory|mem_not_counted_for_evict|maxmemory|maxmemory_policy|errorstat_OOM|cmdstat_ping|cmdstat_set|cmdstat_xadd):(.*)$/s.exec(line);
    if (match) fields.set(match[1], fields.has(match[1]) ? null : match[2]);
  }

  const usedMemoryBytes = integer(fields.get('used_memory'));
  const excludedBytes = integer(fields.get('mem_not_counted_for_evict'));
  const maxmemoryBytes = integer(fields.get('maxmemory'));
  const policy = policies.has(fields.get('maxmemory_policy')) ? fields.get('maxmemory_policy') : null;
  const countedBytes = usedMemoryBytes !== null && excludedBytes !== null && usedMemoryBytes >= excludedBytes
    ? usedMemoryBytes - excludedBytes : null;
  const headroomBytes = countedBytes !== null && maxmemoryBytes > 0 ? maxmemoryBytes - countedBytes : null;
  let capacity = 'unknown';
  if (policy && countedBytes !== null && maxmemoryBytes !== null) {
    if (maxmemoryBytes === 0) capacity = 'unlimited';
    else if (headroomBytes > 0) capacity = 'below_limit';
    else if (headroomBytes === 0) capacity = 'at_limit';
    else capacity = policy === 'noeviction' ? 'over_limit_noeviction' : 'over_limit_other_policy';
  }

  return {
    capacity, policy, usedMemoryBytes, excludedBytes, countedBytes, maxmemoryBytes, headroomBytes,
    cumulative: {
      pingCalls: counter(fields.get('cmdstat_ping'), 'calls'),
      oomErrors: counter(fields.get('errorstat_OOM'), 'count'),
      setRejectedCalls: counter(fields.get('cmdstat_set'), 'rejected_calls'),
      xaddRejectedCalls: counter(fields.get('cmdstat_xadd'), 'rejected_calls'),
    },
  };
}

const timer = setTimeout(() => process.stdin.destroy(new Error()), 3000);
try {
  if (process.argv.length !== 2 || process.stdin.isTTY) throw new Error();
  const buffer = Buffer.alloc(64 * 1024);
  let size = 0;
  for await (const chunk of process.stdin) {
    if (size + chunk.length > buffer.length) throw new Error();
    size += chunk.copy(buffer, size);
  }
  const summary = summarize(buffer.toString('utf8', 0, size));
  console.log(JSON.stringify(summary));
  if (summary.capacity === 'unknown') process.exitCode = 2;
} catch {
  console.error('INVALID_REDIS_INFO_INPUT');
  process.exitCode = 2;
} finally {
  clearTimeout(timer);
}
