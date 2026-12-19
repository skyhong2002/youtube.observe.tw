import { MySqlDialect } from 'drizzle-orm/mysql-core';
import { describe, expect, it } from 'vitest';
import type { Reader, Row } from '../src/db/client.js';
import { BadQuery, NotFound } from '../src/reports/query.js';
import { loadVideoLaunch } from '../src/reports/video-launch.js';

const now = new Date('2026-04-20T00:00:00Z');
const target = { pk: 200, u_id: 24, videoId: 'StartAa0001', title: '目標', channelId: 'UCfixture',
  publishedAt: '2026-03-30 10:00:00', duration: '240', viewCount: 999999 };
const earlier = { ...target, pk: 201, videoId: 'Startaa0001', publishedAt: '2026-03-29 10:00:00' };
function fixture(...sets: Row[][]) {
  const dialect = new MySqlDialect(), calls: ReturnType<typeof dialect.sqlToQuery>[] = [];
  const reader: Reader = {
    async close() {},
    async rows(query, options) {
      expect(options).toMatchObject({ statementMs: 1500, operation: 'video-read' });
      calls.push(dialect.sqlToQuery(query));
      const rows = sets.shift();
      if (!rows) throw new Error('Unexpected read');
      return rows as never;
    },
  };
  return { calls, run: (id = target.videoId) => loadVideoLaunch(reader, id, now) };
}

describe('launch reader', () => {
  it('validates identity before reading and rejects missing or case-folded records', async () => {
    await expect(fixture().run('invalid!')).rejects.toBeInstanceOf(BadQuery);
    await expect(fixture([]).run()).rejects.toBeInstanceOf(NotFound);
    await expect(fixture([earlier]).run()).rejects.toBeInstanceOf(NotFound);
  });
  it('reads only the expected days in the right month and preserves zero and missing values', async () => {
    const { run, calls } = fixture([target], [earlier], [
      { videoId: target.videoId, themonth: '2026-03-01', payload: '{"2026-03-31":{"view":0},"2026-04-01":{"view":4444}}' },
      { videoId: target.videoId, themonth: '2026-04-01', payload: '{"2026-04-01":{"view":false},"2026-04-02":{"view":"84"},"2026-04-06":{"view":"9007199254740993"}}' },
      { videoId: earlier.videoId, themonth: '2026-03-01', payload: '{"2026-03-30":{"view":16}}' },
    ]);
    const data = await run();
    expect(data.points.map(p => p.target?.views)).toEqual([0, undefined, 84, undefined]);
    expect(data.points[0].peers).toMatchObject([{id: earlier.videoId, views: 16}]);
    expect(data.points[0].percentile).toBeNull();
    expect(calls).toHaveLength(3);
    expect(calls[2].params.at(-1)).toBe(4);
    expect(calls.map(c => c.sql).join(' ')).not.toMatch(/urt_comment|urt_video_log_history|urt_video_schedule|\bviewCount\b|\bstime\b/);
  });
  it('retains the target alone for missing duration and skips damaged and oversized month blobs', async () => {
    const { run, calls } = fixture([{...target, duration: null}], [
      { videoId: target.videoId, themonth: '2026-03-01', payload: 'broken' },
      { videoId: target.videoId, themonth: '2026-04-01', bytes: 16385, payload: null },
    ]);
    const data = await run();
    expect(data).toMatchObject({ reason: 'unknown', scanned: 0, truncated: true });
    expect(data.points.every(p => p.target === null)).toBe(true);
    expect(calls).toHaveLength(2);
  });
  it('never uses a scheduled time or a thumbnail alone as an actual launch', async () => {
    for (const extra of [{thumbnails: 'default.jpg?v=12'}, {livePk: 10, scheduled: '2026-03-30 10:00:00'},
      {livePk: 10, tvbsPk: 5, actual: '2026-03-30 10:00:00', tvbsActual: '2026-03-30 10:00:01'}]) {
      expect(await fixture([{...target, ...extra}]).run()).toMatchObject({ kind: 'broadcast', start: null, reason: 'missing-start' });
    }
  });
  it('rejects duplicates, private records, future releases and exact-channel mismatches before reading history', async () => {
    const { run, calls } = fixture([target], [earlier, {...earlier, pk: 199},
      {...earlier, pk: 196, videoId: 'Private0001', title: 'Private video'},
      {...earlier, pk: 195, videoId: 'Deleted0001', title: 'Deleted video'},
      {...earlier, pk: 198, videoId: 'Another0001', channelId: 'UCFixture'},
      {...earlier, pk: 197, videoId: 'Newer000000', publishedAt: '2026-04-01 10:00:00'}], []);
    expect(await run()).toMatchObject({ scanned: 6, eligible: 0 });
    expect(calls[2].params.at(-1)).toBe(2);
  });
});
