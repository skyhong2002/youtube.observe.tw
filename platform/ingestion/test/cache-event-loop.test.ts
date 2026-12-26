import { afterEach, expect, it, vi } from 'vitest';
import { keywordRelationCacheJob, scanVideos, type CacheContext } from '../src/report-caches.js';

afterEach(() => { vi.restoreAllMocks(); });

it.each(['scan', 'relations'])('allows pending I/O during a day of %s matching', async kind => {
  const rows = ['a', 'b', 'c', 'd'].map(title => ({
    title, videoId: title, u_id: 1, viewCount: 1, publishedAt: '2032-01-01 08:00:00',
  }));
  const query = vi.fn();
  if (kind === 'relations') query.mockResolvedValueOnce([[{ u_id: 1 }]]);
  query.mockResolvedValueOnce([[{ n: rows.length, bytes: 4 }]]).mockResolvedValueOnce([rows]);
  const ctx = { db: { query }, execute: false } as unknown as CacheContext;
  const day = '2032-01-01';
  const visited: string[] = [];
  // Simulate CPU cost without busy-waiting. The probe itself runs on the real event loop.
  let elapsed = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => elapsed);
  function match(title: string) {
    if (!visited.length) setImmediate(() => visited.push('probe'));
    visited.push(title);
    elapsed += 30;
    return [];
  }
  if (kind === 'scan') {
    await scanVideos(ctx, [1], day+' 00:00:00', day+' 23:59:59', 100, row => match(row.title));
  } else {
    await keywordRelationCacheJob(ctx, {
      from: day, to: day, days: 1, channelLimit: 10, videoLimit: 100, tagIds: [], subject: 'test',
    }, { version: 'fixture', coverage: 'fixture', rule: 'fixture', match });
  }
  expect(visited).toEqual(['a', 'b', 'probe', 'c', 'd']);
});
