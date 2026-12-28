import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const tool = fileURLToPath(new URL('./redis-capacity.mjs', import.meta.url));
const memory = '# Memory\r\nused_memory:1024\r\nmem_not_counted_for_evict:64\r\nmaxmemory:1000\r\nmaxmemory_policy:noeviction\r\n';
const history = `# Errorstats
errorstat_OOM:count=12
# Commandstats
cmdstat_ping:calls=99,usec=228,rejected_calls=0,failed_calls=0
cmdstat_set:calls=20,usec=5,rejected_calls=4,failed_calls=3
cmdstat_xadd:calls=3,usec=4,rejected_calls=2,failed_calls=1
`;

function run(input, ...args) {
  return spawnSync(process.execPath, [tool, ...args], {
    input, encoding: 'utf8', timeout: 5000, env: { REDIS_URL: 'redis://private.invalid' },
  });
}

function report(input, status = 0) {
  const result = run(input);
  assert.equal(result.status, status);
  assert.equal(result.stderr, '');
  return JSON.parse(result.stdout);
}

test('counts bytes after exclusions and keeps historical errors separate from current pressure', () => {
  const summary = report(memory + history + 'used_memory_rss:9000\nused_memory_peak:8000\n');
  assert.deepEqual(summary, {
    capacity: 'below_limit', policy: 'noeviction',
    usedMemoryBytes: 1024, excludedBytes: 64, countedBytes: 960, maxmemoryBytes: 1000, headroomBytes: 40,
    cumulative: { pingCalls: 99, oomErrors: 12, setRejectedCalls: 4, xaddRejectedCalls: 2 },
  });
});

test('distinguishes noeviction pressure, other policies, equality and no configured limit', () => {
  const over = memory.replace('1024', '1065');
  const summary = report(over);
  assert.equal(summary.capacity, 'over_limit_noeviction');
  assert.equal(summary.headroomBytes, -1);
  assert.deepEqual(summary.cumulative, { pingCalls: null, oomErrors: null, setRejectedCalls: null, xaddRejectedCalls: null });
  const withHistory = report(over + history);
  assert.equal(withHistory.capacity, 'over_limit_noeviction');
  assert.equal(withHistory.cumulative.pingCalls, 99);
  assert.equal(report(over.replace('noeviction', 'allkeys-lru')).capacity, 'over_limit_other_policy');
  assert.equal(report(memory.replace('1024', '1064')).capacity, 'at_limit');
  const unlimited = report(memory.replace('1000', '0'));
  assert.equal(unlimited.capacity, 'unlimited');
  assert.equal(unlimited.headroomBytes, null);
});

test('explicit zeroes stay distinct from missing fields', () => {
  const summary = report(memory.replace('64', '0') + 'errorstat_OOM:count=0\ncmdstat_set:rejected_calls=0\n');
  assert.equal(summary.countedBytes, 1024);
  assert.equal(summary.capacity, 'over_limit_noeviction');
  assert.deepEqual(summary.cumulative, { pingCalls: null, oomErrors: 0, setRejectedCalls: 0, xaddRejectedCalls: null });
});

test('missing, ambiguous and invalid memory fields cannot give a capacity verdict', () => {
  for (const input of ['', history, memory + memory, memory.replace('maxmemory:1000', ''),
    memory.replace('maxmemory_policy:noeviction', ''), memory.replace('mem_not_counted_for_evict:64', ''),
    memory.replace('64', '1025'), memory.replace('1024', '-1'), memory.replace('1024', '1KiB'),
    memory.replace('1000', '9007199254740993'), memory.replace('noeviction', 'private-policy')]) {
    const summary = report(input, 2);
    assert.equal(summary.capacity, 'unknown');
    assert.doesNotMatch(JSON.stringify(summary), /private/);
  }
});

test('truncated and malformed duplicate fields never reuse the first value', () => {
  for (const end of ['\r', '\r\r\n', '\u2028', '\u2029']) {
    const duplicate = report(memory + 'used_memory:1065' + end, 2);
    assert.equal(duplicate.capacity, 'unknown');
    assert.equal(duplicate.headroomBytes, null);
    const counters = report(memory + history + 'cmdstat_set:rejected_calls=8' + end);
    assert.equal(counters.cumulative.setRejectedCalls, null);
  }
});

test('only exact counter dimensions appear and no raw or unrelated values escape', () => {
  const summary = report(memory + `run_id:private-id
cmdstat_setnx:rejected_calls=999
cmdstat_set:calls=800,failed_calls=77
cmdstat_xadd:rejected_calls=2,rejected_calls=3
cmdstat_ping:calls=private-value
errorstat_OOM:count=1private
errorstat_OTHER:count=400
`);
  assert.deepEqual(summary.cumulative, { pingCalls: null, oomErrors: null, setRejectedCalls: null, xaddRejectedCalls: null });
  assert.doesNotMatch(JSON.stringify(summary), /private|OTHER|999/);
});

test('rejects oversized input and unexpected arguments without echoing details or accepting a prefix', () => {
  const full = memory.padEnd(64 * 1024, ' ');
  assert.equal(report(full).capacity, 'below_limit');
  for (const result of [run(full + 'x'), run(memory + '彩'.repeat(22_000)), run(memory, '--private')]) {
    assert.equal(result.status, 2);
    assert.equal(result.stdout, '');
    assert.equal(result.stderr, 'INVALID_REDIS_INFO_INPUT\n');
  }
});
