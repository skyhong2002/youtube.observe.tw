import { sql, type SQL } from 'drizzle-orm';
import type { Reader, Row } from '../db/client.js';
import type { LaunchObservation, LaunchVideo, VideoLaunchData } from '../video-launch-contracts.js';
import { integer, object, text } from './normalize.js';
import { NotFound, videoId } from './query.js';
import { computeLaunch, eligibleLaunchVideo, launchStart, LAUNCH_DAYS } from './video-launch-stats.js';

const NEIGHBOURS = 128, PEERS = 60, MONTH_BYTES = 16 * 1024;
const readOptions = { statementMs: 1500, operation: 'video-read' } as const;

// Both live tables have a unique videoId. Duration does not. Ignore ambiguous
// duration records rather than multiplying the video or silently choosing a kind.
function metadata(source: SQL, where: SQL) {
  return sql`SELECT v.pk, v.u_id, v.videoId, v.channelId, LEFT(v.title,256) AS title, v.publishedAt,
      v.thumbnails, CASE WHEN COUNT(d.pk_video)=1 THEN MAX(d.duration) END AS duration,
      l.pk AS livePk, t.pk AS tvbsPk, l.actualStartTime AS actual, t.actualStartTime AS tvbsActual,
      COALESCE(l.scheduledStartTime,t.scheduledStartTime) AS scheduled,
      GREATEST(COALESCE(l.del_flag,0),COALESCE(t.del_flag,0)) AS retired
    FROM ${source}
    LEFT JOIN urt_video_duration d ON d.videoId=v.videoId AND BINARY d.videoId=BINARY v.videoId
    LEFT JOIN urt_video_live l ON l.videoId=v.videoId AND BINARY l.videoId=BINARY v.videoId
    LEFT JOIN urt_video_live_tvbs t ON t.videoId=v.videoId AND BINARY t.videoId=BINARY v.videoId
    WHERE ${where}
    GROUP BY v.pk,v.u_id,v.videoId,v.channelId,v.title,v.publishedAt,v.thumbnails,
      l.pk,t.pk,l.actualStartTime,t.actualStartTime,l.scheduledStartTime,t.scheduledStartTime,l.del_flag,t.del_flag`;
}

function asVideo(row: Row): LaunchVideo {
  const actual = text(row.actual), other = text(row.tvbsActual), title = text(row.title);
  return {
    id: text(row.videoId), channelId: text(row.channelId), title, publishedAt: text(row.publishedAt),
    duration: integer(row.duration),
    // Match the upload discovery signals, including a pending or missing live row.
    hasLive: row.livePk != null || row.tvbsPk != null || /default_live\.jpg|default\.jpg\?v=/.test(text(row.thumbnails)),
    actualStart: actual && other && actual !== other ? null : actual || other || null,
    scheduledStart: text(row.scheduled) || null,
    deleted: Number(row.retired) >= 1 || /^(?:Private|Deleted) video$/i.test(title.trim()),
  };
}

async function cohort(reader: Reader, target: LaunchVideo, pk: number, uid: number) {
  // InnoDB's u_id index includes the primary key. Neighbouring PKs bound
  // discovery work in both directions (playlists can arrive newest first).
  // PK is never the test for earlier publication.
  const scope = sql`(
    (SELECT pk FROM urt_video WHERE u_id=${uid} AND pk<${pk} ORDER BY pk DESC LIMIT ${NEIGHBOURS+1})
    UNION ALL
    (SELECT pk FROM urt_video WHERE u_id=${uid} AND pk>${pk} ORDER BY pk ASC LIMIT ${NEIGHBOURS+1})
  ) s STRAIGHT_JOIN urt_video v ON v.pk=s.pk`;
  const rows = await reader.rows(metadata(scope, sql`v.u_id=${uid}`), readOptions);
  const before = rows.filter(r => Number(r.pk) < pk).sort((a,b) => Number(b.pk)-Number(a.pk));
  const after = rows.filter(r => Number(r.pk) > pk).sort((a,b) => Number(a.pk)-Number(b.pk));
  const scanned = [...before.slice(0, NEIGHBOURS), ...after.slice(0, NEIGHBOURS)];
  const frequencies = new Map<unknown, number>();
  for (const row of rows) frequencies.set(row.videoId, (frequencies.get(row.videoId) ?? 0) + 1);
  const matches = scanned.map(asVideo).filter(v => frequencies.get(v.id) === 1 && eligibleLaunchVideo(target, v))
    .sort((a,b) => b.publishedAt.localeCompare(a.publishedAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return {
    candidates: matches.slice(0, PEERS), scanned: scanned.length,
    truncated: scanned.length < rows.length || matches.length > PEERS,
  };
}

async function observations(reader: Reader, videos: LaunchVideo[]) {
  // Request only the unique (videoId, themonth) keys covering the checkpoints.
  const wanted = new Map<string, Set<string>>();
  const predicates: SQL[] = [];
  let rowBudget = 0;
  for (const v of videos) {
    const day = launchStart(v)?.slice(0,10);
    if (!day || wanted.has(v.id)) continue;
    const dates = new Set(LAUNCH_DAYS.map(offset => new Date(Date.parse(day+'T00:00:00Z') + offset*86400000).toISOString().slice(0,10)));
    wanted.set(v.id, dates);
    const months = [...new Set([...dates].map(d => d.slice(0,7)+'-01'))];
    rowBudget += months.length;
    predicates.push(sql`(videoId=${v.id} AND BINARY videoId=BINARY ${v.id} AND themonth IN (${sql.join(months.map(m => sql`${m}`), sql`,`)}))`);
  }
  const points: LaunchObservation[] = [];
  let truncated = false;
  if (rowBudget) {
    const logs = await reader.rows(sql`SELECT videoId,themonth,OCTET_LENGTH(thedata) AS bytes,
      CASE WHEN OCTET_LENGTH(thedata)<=${MONTH_BYTES} THEN thedata END AS payload
      FROM urt_video_log WHERE ${sql.join(predicates, sql` OR `)} LIMIT ${rowBudget}`, readOptions);
    for (const log of logs) {
      if (Number(log.bytes) > MONTH_BYTES) { truncated = true; continue; }
      const id = text(log.videoId), data = object(log.payload);
      for (const date of wanted.get(id) ?? []) {
        if (text(log.themonth) !== date.slice(0,7)+'-01') continue;
        const entry = data[date];
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
        const views = (entry as Row).view;
        if (typeof views !== 'number' && !(typeof views === 'string' && /^\d+$/.test(views))) continue;
        const n = integer(views);
        if (n !== null && n >= 0) points.push({ id, date, views: n });
      }
    }
  }
  return { points, truncated };
}

export async function loadVideoLaunch(reader: Reader, id: string, now = new Date()): Promise<VideoLaunchData> {
  videoId(id);
  const selected = metadata(sql`urt_video v`, sql`v.videoId=${id} AND BINARY v.videoId=BINARY ${id}`);
  const [row] = await reader.rows(sql`${selected} ORDER BY v.pk DESC LIMIT 1`, readOptions);
  if (!row || row.videoId !== id) throw new NotFound();
  const target = asVideo(row), uid = integer(row.u_id), pk = integer(row.pk);
  const empty = computeLaunch(target, [], [], now, false);
  if (!empty.start || empty.reason === 'upcoming') return empty;
  const { candidates, scanned, truncated } = !empty.reason && uid && uid > 0 && pk && pk > 0
    ? await cohort(reader, target, pk, uid)
    : { candidates: [], scanned: 0, truncated: false };
  const logs = await observations(reader, [target, ...candidates]);
  return { ...computeLaunch(target, candidates, logs.points, now, truncated || logs.truncated), scanned };
}
