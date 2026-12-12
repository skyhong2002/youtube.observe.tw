import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { VIDEO_REFRESH_PER_BATCH, type VideoRefreshStatus } from '../../shared/video-refresh.js';
import { YoutubeError } from './quota.js';
import type { SourceJobContext } from './video-statistics.js';

export type ClaimedRefresh = { id: string; row: RowDataPacket };
export type RefreshOutcome = Exclude<VideoRefreshStatus, 'pending' | 'fetching' | 'cancelled' | 'expired'>;

/** Fails requests orphaned by an earlier run, then claims up to five pending admin requests (oldest first) whose video has a source row; a request
 * for an unknown video ends as `missing` without an API call. */
export async function claimVideoRefresh(ctx: SourceJobContext, limit: number): Promise<ClaimedRefresh[]> {
  await ctx.assertOwnership();
  // Runs hold the workflow writer lock, so a request still `fetching` now was left by a run that died.
  await ctx.db.execute(`UPDATE ts_video_refresh_requests SET status='failed',finished_at=UTC_TIMESTAMP(3) WHERE status='fetching'`);
  const [pending] = await ctx.db.query<RowDataPacket[]>(`SELECT request_id,video_id FROM ts_video_refresh_requests
    WHERE status='pending' AND expires_at>UTC_TIMESTAMP(3) ORDER BY id LIMIT ?`, [Math.min(limit, VIDEO_REFRESH_PER_BATCH)]);
  if (!pending.length) return [];
  const [videos] = await ctx.db.query<RowDataPacket[]>('SELECT * FROM urt_video WHERE videoId IN (?)', [pending.map(row => row.video_id)]);
  const claimed: ClaimedRefresh[] = [];
  for (const item of pending) {
    const row = videos.find(candidate => candidate.videoId === item.video_id);
    await ctx.assertOwnership();
    if (!row) {
      await ctx.db.execute(`UPDATE ts_video_refresh_requests SET status='missing',finished_at=UTC_TIMESTAMP(3)
        WHERE request_id=? AND status='pending' AND expires_at>UTC_TIMESTAMP(3)`, [item.request_id]);
      continue;
    }
    const [result] = await ctx.db.execute<ResultSetHeader>(`UPDATE ts_video_refresh_requests SET status='fetching'
      WHERE request_id=? AND status='pending' AND expires_at>UTC_TIMESTAMP(3)`, [item.request_id]);
    if (result.affectedRows === 1) claimed.push({ id: item.request_id, row });
  }
  return claimed;
}

export async function finishVideoRefresh(ctx: SourceJobContext, id: string, status: RefreshOutcome, views: number | null = null) {
  await ctx.assertOwnership();
  await ctx.db.execute(`UPDATE ts_video_refresh_requests SET status=?,views=?,finished_at=?
    WHERE request_id=? AND status='fetching'`, [status, views, status === 'updated' ? ctx.now : (ctx.clock?.() ?? new Date()), id]);
}

export function videoRefreshFailure(error: unknown): RefreshOutcome {
  return error instanceof YoutubeError && ['quota-budget', 'quota-daily', 'quota-exhausted'].includes(error.code) ? 'quota' : 'failed';
}
