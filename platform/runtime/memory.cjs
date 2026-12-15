'use strict';

const { getHeapStatistics } = require('node:v8');
const { PerformanceObserver, constants } = require('node:perf_hooks');

// The observer runs asynchronously. This is a low-water sample shortly
// after a natural major collection, not an exact count of live objects.
function monitorMemory(role, counts, output = process.stderr) {
  let majorCollections = 0;
  let low = null;
  const observer = new PerformanceObserver(list => {
    for (const entry of list.getEntries()) {
      if (entry.detail.kind !== constants.NODE_PERFORMANCE_GC_MAJOR) continue;
      majorCollections++;
      const used = getHeapStatistics().used_heap_size;
      low = Math.min(low ?? Infinity, used);
    }
  });
  observer.observe({ entryTypes: ['gc'] });
  const timer = setInterval(() => {
    if (output.writableNeedDrain) return;
    const usage = process.memoryUsage();
    const heap = getHeapStatistics();
    const record = {
      event: 'runtime-memory', role, uptime: Math.floor(process.uptime()),
      rss: usage.rss, heapUsed: usage.heapUsed, heapTotal: usage.heapTotal,
      heapPhysical: heap.total_physical_size, heapLimit: heap.heap_size_limit,
      external: usage.external, arrayBuffers: usage.arrayBuffers,
      majorCollections, postMajorLow: low,
      ...counts(),
    };
    majorCollections = 0;
    low = null;
    output.write(JSON.stringify(record) + '\n');
  }, 60_000).unref();
  return () => { clearInterval(timer); observer.disconnect(); };
}

module.exports = { monitorMemory };
