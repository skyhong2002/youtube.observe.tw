import { test } from 'node:test';
import assert from 'node:assert/strict';
import { monitorMemory } from '../runtime/memory.cjs';

test('memory telemetry emits numeric aggregates only, skips backpressure and stops cleanly', t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const lines = [];
  const output = { writableNeedDrain: true, write: line => lines.push(line) };
  const stop = monitorMemory('gateway', () => ({ activeResponses: 2 }), output);
  try {
    t.mock.timers.tick(60_000);
    assert.equal(lines.length, 0);
    output.writableNeedDrain = false;
    t.mock.timers.tick(60_000);
    const { event, role, activeResponses, postMajorLow, ...metrics } = JSON.parse(lines[0]);
    assert.equal(event, 'runtime-memory');
    assert.equal(role, 'gateway');
    assert.equal(activeResponses, 2);
    assert.equal(postMajorLow, null);
    assert.ok(metrics.rss > 0 && metrics.heapPhysical > 0 && metrics.heapLimit > 0);
    assert.ok(Object.values(metrics).every(Number.isFinite));
  } finally { stop(); }
  t.mock.timers.tick(60_000);
  assert.equal(lines.length, 1);
});
