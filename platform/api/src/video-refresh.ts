import type { FastifyInstance } from 'fastify';
import mysql, { type RowDataPacket } from 'mysql2/promise';
import { VIDEO_REFRESH_REQUEST_ID, VIDEO_REFRESH_TTL_HOURS, VIDEO_REFRESH_VIDEO_ID, type VideoRefreshState } from '../../shared/video-refresh.js';
import { privateAuthReply, type AuthRuntime } from './auth/index.js';
import { boundedLimiter } from './rate-limit.js';

/** Administrator requests to refresh one video's statistics on the next scheduled
 * `youtube.videos.stats` run (「手動加入抓取排程」). Requests live only in the TS state table. */
export interface VideoRefreshStore {
  read(videoId: string): Promise<VideoRefreshState>;
  enqueue(videoId: string, requestId: string, actor: string): Promise<void>;
  cancel(videoId: string, requestId: string): Promise<void>;
  close?(): Promise<void>;
}

export function mysqlVideoRefreshStore(stateUrl: string, reportsUrl: string): VideoRefreshStore {
  const options = { connectionLimit: 2, queueLimit: 16, connectTimeout: 3000, dateStrings: true, timezone: 'Z' } as const;
  const state = mysql.createPool({ ...options, uri: stateUrl });
  const reports = mysql.createPool({ ...options, uri: reportsUrl });
  const iso = (value: string) => new Date(value.replace(' ', 'T') + 'Z').toISOString();
  return {
    async read(videoId) {
      const [[[known]], [[latest]]] = await Promise.all([
        reports.execute<RowDataPacket[]>('SELECT 1 FROM urt_video WHERE videoId=? AND BINARY videoId=BINARY ? LIMIT 1', [videoId, videoId]),
        state.execute<RowDataPacket[]>(`SELECT request_id, status, requested_at, finished_at, views,
          CASE WHEN status IN ('pending','fetching') AND expires_at<=UTC_TIMESTAMP(3) THEN expires_at END AS expired_at
          FROM ts_video_refresh_requests WHERE video_id=? ORDER BY id DESC LIMIT 1`, [videoId]),
      ]);
      const finishedAt = latest?.expired_at ?? latest?.finished_at;
      return { eligible: Boolean(known), request: latest ? {
        id: latest.request_id, status: latest.expired_at ? 'expired' : latest.status,
        requestedAt: iso(latest.requested_at), finishedAt: finishedAt ? iso(finishedAt) : null,
        views: latest.views == null ? null : Number(latest.views),
      } : null };
    },
    async enqueue(videoId, requestId, actor) {
      await state.execute(`UPDATE ts_video_refresh_requests SET status='expired',finished_at=expires_at
        WHERE active_video_id=? AND expires_at<=UTC_TIMESTAMP(3)`, [videoId]);
      await state.execute(`INSERT INTO ts_video_refresh_requests (request_id,video_id,actor,requested_at,expires_at)
        VALUES (?,?,?,UTC_TIMESTAMP(3),DATE_ADD(UTC_TIMESTAMP(3),INTERVAL ${VIDEO_REFRESH_TTL_HOURS} HOUR))
        ON DUPLICATE KEY UPDATE id=id`, [requestId, videoId, actor]);
    },
    async cancel(videoId, requestId) {
      await state.execute(`UPDATE ts_video_refresh_requests SET status='cancelled',finished_at=UTC_TIMESTAMP(3)
        WHERE video_id=? AND request_id=? AND status='pending' AND expires_at>UTC_TIMESTAMP(3)`, [videoId, requestId]);
    },
    async close() { await Promise.all([state.end(), reports.end()]); },
  };
}

export async function registerVideoRefresh(app: FastifyInstance, auth: AuthRuntime, store: VideoRefreshStore | null) {
  if (store) app.addHook('onClose', async () => { await store.close?.(); });
  const allowWrite = boundedLimiter(10, 60_000, 40);
  await app.register(async routes => {
    routes.addHook('onRequest', async (_request, reply) => { privateAuthReply(reply); });
    routes.setErrorHandler((error, _request, reply) => {
      const invalid = error != null && typeof error === 'object' && 'statusCode' in error && typeof error.statusCode === 'number' && error.statusCode < 500;
      return reply.code(invalid ? 400 : 503).send({ error: { code: invalid ? 'INVALID_REQUEST' : 'ACCOUNT_UNAVAILABLE' } });
    });
    routes.route<{ Params: { videoId: string }; Body: { requestId?: unknown } }>({
      method: ['GET', 'POST', 'DELETE'], url: '/auth/admin/video-refresh/:videoId', bodyLimit: 1024,
      async handler(request, reply) {
        const write = request.method !== 'GET';
        const user = await auth.requireAdmin(request, reply, write);
        if (!user) return reply;
        if (!store) return write ? reply.code(503).send({ error: { code: 'WRITE_DISABLED' } }) : { eligible: false, request: null } satisfies VideoRefreshState;
        const { videoId } = request.params;
        if (!VIDEO_REFRESH_VIDEO_ID.test(videoId)) return reply.code(400).send({ error: { code: 'INVALID_REQUEST' } });
        if (!write) return store.read(videoId);
        const requestId = request.body?.requestId;
        if (typeof requestId !== 'string' || !VIDEO_REFRESH_REQUEST_ID.test(requestId)) return reply.code(400).send({ error: { code: 'INVALID_REQUEST' } });
        const actor = auth.actor(user);
        if (!allowWrite(actor, Date.now())) return reply.header('Retry-After', '60').code(429).send({ error: { code: 'RATE_LIMITED' } });
        if (request.method === 'DELETE') await store.cancel(videoId, requestId.toLowerCase());
        else {
          const current = await store.read(videoId);
          if (!current.eligible) return reply.code(409).send({ error: { code: 'VIDEO_REFRESH_UNKNOWN_VIDEO' } });
          await store.enqueue(videoId, requestId.toLowerCase(), actor);
          reply.code(202);
        }
        return store.read(videoId);
      },
    });
  });
}
