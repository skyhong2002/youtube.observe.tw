import {sql} from 'drizzle-orm';
import type {UpcomingLiveData} from '../contracts.js';
import type {Reader} from '../db/client.js';
import {integer, taipeiSql, text, timestamp} from './normalize.js';

const WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const LIMIT = 50;
const VIDEO_ID_PATTERN = '^[A-Za-z0-9_-]{11}$';
const videoIdPattern = new RegExp(VIDEO_ID_PATTERN);

export async function upcomingLive(reader: Reader, now: Date): Promise<UpcomingLiveData> {
    const through = new Date(+now + WINDOW_MS);
    // Resolve metadata only for the first page of scheduled rows. A stream without
    // cached metadata can still have a valid schedule and YouTube watch link.
    const rows = await reader.rows(sql`
        SELECT l.videoId, l.scheduledStartTime, l.mtime,
               COALESCE(NULLIF(TRIM(s.title), ''), NULLIF(TRIM(v.title), '')) AS title,
               l.channelId, l.channelTitle
        FROM (
            SELECT l.pk, l.videoId, l.scheduledStartTime, l.mtime, l.u_id AS channelId, c.title AS channelTitle
            FROM urt_video_live l
            JOIN urt_channel c ON c.u_id = l.u_id AND (c.flag_del IS NULL OR c.flag_del < 1)
            WHERE l.scheduledStartTime > ${taipeiSql(now)}
              AND l.scheduledStartTime <= ${taipeiSql(through)}
              AND l.actualStartTime IS NULL AND l.actualEndTime IS NULL
              AND COALESCE(l.del_flag, 0) = 0
              AND OCTET_LENGTH(l.videoId) = 11
              AND BINARY l.videoId REGEXP BINARY ${VIDEO_ID_PATTERN}
            ORDER BY l.scheduledStartTime, l.pk
            LIMIT ${LIMIT + 1}
        ) l
        LEFT JOIN urt_show_video_live s ON s.pk_live = l.pk
        LEFT JOIN urt_video v ON v.pk = (
            SELECT MAX(v2.pk) FROM urt_video v2
            WHERE v2.videoId = l.videoId AND BINARY v2.videoId = BINARY l.videoId
        )
        ORDER BY l.scheduledStartTime, l.pk
    `, {statementMs: 1500});

    return {
        through: through.toISOString(),
        hasMore: rows.length > LIMIT,
        rows: rows.slice(0, LIMIT).flatMap(row => {
            const id = text(row.videoId);
            const scheduledAt = timestamp(row.scheduledStartTime), channelId = integer(row.channelId);
            return videoIdPattern.test(id) && scheduledAt ? [{
                id, scheduledAt,
                title: text(row.title).trim() || '直播標題尚未取得',
                // The channel id lets the shared media enrichment attach its avatar, as in other video tables.
                channelId: channelId !== null && channelId > 0 ? channelId : null,
                channelTitle: text(row.channelTitle).trim() || '頻道名稱尚未取得',
                updatedAt: timestamp(row.mtime),
            }] : [];
        }),
    };
}
