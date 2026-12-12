export const VIDEO_REFRESH_VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
export const VIDEO_REFRESH_REQUEST_ID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
/** The statistics worker runs every minute; an hour covers a stalled worker or a paused schedule. */
export const VIDEO_REFRESH_TTL_HOURS = 1;
export const VIDEO_REFRESH_PER_BATCH = 5;

export type VideoRefreshStatus = 'pending' | 'fetching' | 'updated' | 'missing' | 'quota' | 'failed' | 'cancelled' | 'expired';
export interface VideoRefreshRequest {
  id: string;
  status: VideoRefreshStatus;
  requestedAt: string;
  finishedAt: string | null;
  views: number | null;
}
export interface VideoRefreshState {
  /** The video has a source row the statistics workflow can refresh. */
  eligible: boolean;
  request: VideoRefreshRequest | null;
}
