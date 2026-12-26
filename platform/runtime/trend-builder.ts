import type { Connection, RowDataPacket } from 'mysql2/promise';
import { groupDefinitions } from '../api/src/reports/group-definitions.js';
import { hourlyPeak } from '../api/src/reports/live-cache-shapes.js';
import { idList } from '../api/src/reports/query.js';
import type { Bucket, DailyTrend } from '../api/src/trend-store.js';
import { cacheChannels, legacyTagChannels } from '../ingestion/src/report-caches.js';
import { liveDayMetrics } from '../ingestion/src/maintenance-caches.js';
import type { TagDictionary } from '../ingestion/src/tag-backfill.js';
import { matchVocabulary } from '../jobs/src/match.js';
import type { VocabularySnapshot } from '../jobs/src/vocabulary.js';
import { matchingRuleForSnapshot } from '../shared/youtube-match-policy.js';
import { tagMetricsAccumulator } from '../shared/cache-metrics.js';

export function aggregateTrend(
    kind: Bucket['kind'],
    groups: Set<number>[],
    rows: RowDataPacket[],
    snapshot: VocabularySnapshot,
): DailyTrend {
    const source = { version: snapshot.id, coverage: snapshot.coverage, rule: matchingRuleForSnapshot(snapshot) };
    const dictionary: TagDictionary = {
        ...source,
        match: (title, description) => matchVocabulary({ title, description }, snapshot),
    };
    const result: DailyTrend = { source, observed: [], unknown: [], values: new Map() };
    for (const [i, channels] of groups.entries()) {
        const selected = rows.filter((r) => channels.has(Number(r.u_id)));
        result.observed.push(selected.length > 0);
        result.unknown.push(0);
        const put = (term: string, views: number, videos: number, score = 0) => {
            const values = result.values.get(term) ?? [];
            values[i] = [views, videos, score];
            result.values.set(term, values);
        };
        if (kind === 'live') {
            const live = liveDayMetrics(selected, dictionary);
            const views = JSON.parse(live.tags_views),
                videos = JSON.parse(live.tags_video);
            for (const term of Object.keys(views)) put(term, hourlyPeak(views[term])!, hourlyPeak(videos[term])!);
        } else {
            const acc = tagMetricsAccumulator();
            for (const row of selected)
                acc.add({
                    viewCount: row.viewCount,
                    matches: dictionary.match(row.title ?? '', row.description ?? ''),
                });
            const m = acc.result();
            result.unknown[i] = m.unknown_view_videos;
            for (const term of Object.keys(m.tags_views))
                put(
                    term,
                    m.tags_views[term],
                    m.tags_video[term],
                    Object.hasOwn(m.tags_result, term) ? Number(m.tags_result[term]) : 0,
                );
        }
    }
    return result;
}

export async function buildDay(db: Connection, b: Bucket, snapshot: VocabularySnapshot) {
    const ctx = {
        db,
        now: new Date(),
        execute: false,
        async assertOwnership() {
            throw new Error('Read-only');
        },
    };
    const groups: Set<number>[] = [];
    const live = b.kind === 'live';
    for (const { filters } of groupDefinitions[b.group].groups) {
        const selection = {
            tagIds: idList(filters.tagid),
            orTagIds: idList(filters.or),
            notTagIds: idList(filters.not),
        };
        if (live) {
            groups.push(
                new Set(
                    await cacheChannels(ctx, {
                        ...selection,
                        from: b.day,
                        to: b.day,
                        days: 1,
                        channelLimit: 5000,
                        videoLimit: 20000,
                    }),
                ),
            );
        } else {
            const { channels, truncated } = await legacyTagChannels(ctx, selection, 5000);
            if (truncated) throw new Error('Channel limit');
            groups.push(new Set(channels));
        }
    }
    // Read a single bounded slice for all overlapping groups. Check byte sizes
    // before transfer, then check the returned rows again before publication.
    const ids = [...new Set(groups.flatMap((g) => [...g]))];
    if (!ids.length || ids.length > 10000) throw new Error('Channel limit');
    const source = live
        ? 'SELECT l.u_id,l.videoId,l.log_json,v.title FROM urt_video_live_log l LEFT JOIN urt_video v ON v.videoId=l.videoId AND BINARY v.videoId=BINARY l.videoId WHERE l.the_date=? AND l.u_id IN (?)'
        : 'SELECT u_id,viewCount,title,description FROM urt_video WHERE publishedAt BETWEEN ? AND ? AND u_id IN (?)';
    const params = live ? [b.day, ids] : [b.day + ' 00:00:00', b.day + ' 23:59:59', ids];
    const payload = live ? 'log_json' : 'description';
    const size = `COALESCE(OCTET_LENGTH(title),0)+COALESCE(OCTET_LENGTH(${payload}),0)`;
    const [meta] = await db.query<RowDataPacket[]>(
        `SELECT COUNT(*) AS n,SUM(${size}) AS bytes FROM (${source} LIMIT 20001) bounded`,
        params,
    );
    const maxBytes = 32 * 1024 * 1024;
    if (Number(meta[0].n) > 20000 || Number(meta[0].bytes) > maxBytes) throw new Error('Source limit');
    const [rows] = await db.query<RowDataPacket[]>(source + ' LIMIT 20001', params);
    if (
        rows.length > 20000 ||
        rows.reduce((n, r) => n + Buffer.byteLength(r.title ?? '') + Buffer.byteLength(r[payload] ?? ''), 0) > maxBytes
    )
        throw new Error('Source changed');
    return aggregateTrend(b.kind, groups, rows, snapshot);
}
