'use strict';

const { createRequire } = require('node:module');

// Next 16.3.8 keeps per-path ISR lifetimes independently of its response
// LRU. This installation uses the built-in memory-only handler. Once the
// body is gone its lifetime cannot be used by a subsequent cache hit.
function bindRouteLifetimes(next, config) {
  if (config.experimental?.isrFlushToDisk !== false || config.cacheHandler || !config.cacheMaxMemorySize) {
    throw new Error('Expected memory-only ISR');
  }
  const { SharedCacheControls } = next('next/dist/server/lib/incremental-cache/shared-cache-controls.external');
  const { getMemoryCache } = next('next/dist/server/lib/incremental-cache/memory-cache.external');
  const controls = SharedCacheControls.cacheControls;
  const cache = getMemoryCache(config.cacheMaxMemorySize);
  if (!(controls instanceof Map) || !Object.hasOwn(cache, 'onEvict') || cache.onEvict !== undefined) {
    throw new Error('Unsupported Next ISR cache layout');
  }
  cache.onEvict = key => controls.delete(key);
  // Next writes the lifetime before attempting insertion. Oversized entries
  // are rejected without an eviction callback. Drop a previous body as well
  // so it can never be served with the rejected replacement's lifetime.
  const set = cache.set;
  cache.set = function (key, entry) {
    const accepted = set.call(this, key, entry);
    if (accepted === false) {
      this.remove(key);
      controls.delete(key);
    }
    return accepted;
  };
  return () => ({ routeLifetimes: controls.size, cacheEntries: cache.size, cacheSize: cache.currentSize });
}

module.exports = { bindRouteLifetimes };
if (require.main === module) {
  // Resolve from the standalone server, which has its own Next installation.
  const next = createRequire(require.resolve('../web/.next/standalone/web/server.js'));
  const counts = bindRouteLifetimes(next, next('./.next/required-server-files.json').config);
  require('./memory.cjs').monitorMemory('ui', counts);
  next('./server.js');
}
