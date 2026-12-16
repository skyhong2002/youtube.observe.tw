import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { bindRouteLifetimes } from '../runtime/next-cache-guard.cjs';

const next = createRequire(import.meta.url);
const { SharedCacheControls } = next('next/dist/server/lib/incremental-cache/shared-cache-controls.external');
const { getMemoryCache } = next('next/dist/server/lib/incremental-cache/memory-cache.external');
const { getRouteCacheKey } = next('next/dist/server/lib/route-cache-key');
const config = { experimental: { isrFlushToDisk: false }, cacheMaxMemorySize: 1024 };

test('the Next adapter only supports memory-only ISR', () => {
  assert.throws(() => bindRouteLifetimes(next, { ...config, experimental: {} }), /memory-only/);
  assert.throws(() => bindRouteLifetimes(next, { ...config, cacheHandler: 'custom' }), /memory-only/);
});

test('Next LRU bounds lifetimes and preserves hot keys across churn and oversized replacements', () => {
  const counts = bindRouteLifetimes(next, config);
  const cache = getMemoryCache(config.cacheMaxMemorySize);
  const controls = new SharedCacheControls({ routes: {}, dynamicRoutes: {} });
  const owner = { kind: 'APP_PAGE', sourceRoute: '/channels/[id]/videos/page' };
  const key = route => getRouteCacheKey(route, owner);
  function insert(route, revalidate, length = 200) {
    controls.set(key(route), { revalidate });
    return cache.set(key(route), { value: { kind: 'APP_PAGE', html: 'x'.repeat(length) } });
  }
  const hot = '/channels/1/videos';
  assert.ok(insert(hot, 60));
  for (let i = 2; i <= 1000; i++) {
    assert.ok(cache.get(key(hot)));
    assert.ok(insert('/channels/' + i + '/videos', 100));
    assert.equal(SharedCacheControls.cacheControls.size, cache.size);
  }
  assert.ok(cache.size < 5);
  assert.deepEqual(counts(), { routeLifetimes: cache.size, cacheEntries: cache.size, cacheSize: cache.currentSize });
  assert.equal(controls.get('/channels/2/videos', owner), undefined);
  assert.equal(controls.get(hot, owner).revalidate, 60);
  assert.ok(insert(hot, 300));
  assert.equal(controls.get(hot, owner).revalidate, 300);
  assert.equal(insert(hot, 900, 1025), false);
  assert.equal(controls.get(hot, owner), undefined);
  assert.equal(cache.has(key(hot)), false);
  assert.equal(controls.get('/channels/1000/videos', owner).revalidate, 100);
});
