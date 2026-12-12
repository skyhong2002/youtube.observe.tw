import type { Connection } from 'mysql2/promise';
import { describe, expect, it, vi } from 'vitest';
import { YoutubeError } from '../src/quota.js';
import { videoStatisticsJob, type SourceJobContext } from '../src/video-statistics.js';

const requested = 'Request1234';
const video = { pk: 900, videoId: requested, publishedAt: '2026-12-11 07:26:00', viewCount: 549, mtime: '2026-12-11 17:37:00' };
const due = (count: number) => Array.from({ length: count }, (_, index) => ({ pk: index + 1, videoId: `Due${String(index).padStart(8, '0')}`, publishedAt: '2026-12-10 08:00:00', viewCount: 10, mtime: '2026-12-11 08:00:00' }));

function fixture(options: { due?: number; known?: boolean; claimed?: boolean; returned?: boolean; error?: YoutubeError } = {}) {
  const query = vi.fn(async (sql: string, params: unknown[] = []) => {
    if (sql.includes('FROM urt_video_schedule v')) return [due(options.due ?? 0)];
    if (sql.includes('FROM ts_video_refresh_requests')) return [[{ request_id: 'request', video_id: requested }]];
    if (sql.includes('WHERE videoId IN')) return [options.known === false ? [] : [video]];
    if (sql.startsWith('SELECT * FROM `urt_video`') && params[0] === requested) return [[video]];
    return [[]];
  });
  const execute = vi.fn(async (_sql: string, _params: unknown[]) => [{ affectedRows: options.claimed === false ? 0 : 1 }]);
  const lookup = vi.fn(async (ids: string[]) => {
    if (options.error) throw options.error;
    return new Map(ids.filter(id => id !== requested || options.returned !== false).map(id => [id, { viewCount: 1200, likeCount: 200, dislikeCount: 0, favoriteCount: 0, commentCount: 40 }]));
  });
  const now = new Date('2026-12-12T11:03:00Z');
  const ctx = { now, clock: () => now, execute: true, assertOwnership: async () => {}, db: { query, execute } as unknown as Connection,
    youtube: { videoStatistics: lookup, attemptsMade: 1 } as unknown as SourceJobContext['youtube'] } satisfies SourceJobContext;
  const outcome = () => execute.mock.calls.find(([sql]) => sql.includes('SET status=?,views=?'))?.[1];
  return { ctx, lookup, execute, outcome };
}

describe('manual video statistics refresh', () => {
  it('calls the API for a requested video even when the regular batch is below its gate', async () => {
    const { ctx, lookup, outcome, execute } = fixture({ due: 3 });
    const result = await videoStatisticsJob(ctx, { limit: 25, priority: true });
    expect(lookup).toHaveBeenCalledExactlyOnceWith([requested]);
    expect(result.applied).toEqual([requested]);
    expect(execute.mock.calls[0]?.[0]).toContain("SET status='failed',finished_at=UTC_TIMESTAMP(3) WHERE status='fetching'");
    expect(outcome()).toEqual(['updated', 1200, ctx.now, 'request']);
    expect(execute.mock.calls.some(([sql, params]) => sql.startsWith('UPDATE `urt_video` SET `mtime`') && params.includes(requested))).toBe(true);
  });

  it('puts the request first and keeps the regular batch when that batch was due anyway', async () => {
    const { ctx, lookup } = fixture({ due: 25 });
    await videoStatisticsJob(ctx, { limit: 25, priority: true });
    expect(lookup).toHaveBeenCalledExactlyOnceWith([requested, ...due(24).map(row => row.videoId)]);
  });

  it('stays off for dry runs, explicit videos and unscheduled runs', async () => {
    for (const [execute, input] of [[false, { priority: true }], [true, { priority: false }], [true, { priority: true, videoId: requested }]] as const) {
      const { ctx, lookup, outcome } = fixture();
      await videoStatisticsJob({ ...ctx, execute }, { limit: 25, ...input });
      expect(outcome()).toBeUndefined();
      if (!('videoId' in input)) expect(lookup).not.toHaveBeenCalled();
    }
  });

  it('ends unknown, cancelled, absent and quota-blocked requests without retrying', async () => {
    const unknown = fixture({ known: false });
    await videoStatisticsJob(unknown.ctx, { limit: 25, priority: true });
    expect(unknown.lookup).not.toHaveBeenCalled();
    expect(unknown.execute.mock.calls.some(([sql]) => sql.includes("status='missing'"))).toBe(true);
    const cancelled = fixture({ claimed: false });
    await videoStatisticsJob(cancelled.ctx, { limit: 25, priority: true });
    expect(cancelled.lookup).not.toHaveBeenCalled();
    const absent = fixture({ returned: false });
    await videoStatisticsJob(absent.ctx, { limit: 25, priority: true });
    expect(absent.outcome()?.slice(0, 2)).toEqual(['missing', null]);
    const quota = fixture({ error: new YoutubeError('quota-budget') });
    await expect(videoStatisticsJob(quota.ctx, { limit: 25, priority: true })).rejects.toMatchObject({ code: 'quota-budget' });
    expect(quota.outcome()?.slice(0, 2)).toEqual(['quota', null]);
    expect(quota.lookup).toHaveBeenCalledTimes(1);
  });
});
