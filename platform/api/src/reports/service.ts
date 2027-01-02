import {rankingMembership} from './ranking-membership.js';
import {countReport} from '../report-counters.js';
import {readQueue} from '../report-admission.js';
import {indexedSearch,metricSearchPrefix,type Lookup} from '../archive-search.js';
import type {TrendStore} from '../trend-store.js';
import {recentCandidates} from '../video-index.js';
import {keywordCoverage} from './keyword-coverage.js';
import type {RankedPoolClient} from './tag-ranked-pool.js';
import type {HomeDiagnosticCallback} from './home-diagnostics.js';
import {homeResultCache} from './home-result-cache.js';
import {matchingRuleForSnapshot,tagDisplayExclusion} from '../../../shared/youtube-match-policy.js';
import {maintainedKeywordIdentities} from './keyword-alias.js';
import {enrichKeywordEvidence,enrichIndexedEvidence,verifyRankedEdits} from './keyword-evidence.js';
import {keywordCandidateSource, keywordIdentityPredicate, latestKeywordVideo, newerKeywordVideo} from './keyword-candidates.js';
import {keywordVideoCache} from './keyword-video-cache.js';
import {cursorPk,cursorTimestamp,decodeVideoCursor,encodeVideoCursor,videoFilterDigest} from '../public-api/cursor.js';
import {eventReport} from './event-report.js';
import {VIDEO_LIST_MAX} from '../../../shared/video-listing.js';
import {enrichVideoListings} from './video-listing.js';
import {currentLive} from './live-current.js';
import { readAiDaily } from './daily-report.js';
import {loadVideoComments,numeric as storedCount,summarizeVideoComments} from './video-analytics.js';
import { CHANNEL_SORTS, type ChannelRankingScope, type ChannelSort } from '../../../shared/channel-ranking.js';
import { optionalChannelAi } from './channel-ai.js';
import { channelNameHistory } from './channel-title-history.js';
import { homeExploration, type KeywordWindows, type KeywordSource } from './home-exploration.js';
import {YOUTUBE_DISPLAY_POLICY_VERSION} from '../../../shared/youtube-match-policy.js';
import { keywordWindowCache, type KeywordWindowStore } from './home-keyword-cache.js';
import { rankingDisplayExclusions } from './keyword-overlay.js';
import { sql, type SQL } from 'drizzle-orm';
import { DataQueryFailed, DataSourceUnavailable, type Reader, type Row } from '../db/client.js';
import type { ChannelData, ChannelRow, ChannelCollection, Collection, HomeData, LiveRow, TagRow, VideoData, VideoRow, VideoCollection, AiDaysData, AiEventData, TopicRelatedData } from '../contracts.js';
import { channel, integer, latest, list, object, tags, text, timestamp, video, taipeiDate, taipeiSql, tagIds } from './normalize.js';
import { BadQuery, NotFound, page, tagFilter, search, positiveId, idList, dateFilter, bounded,utcPublicationWindow,normalizedIdList } from './query.js';
import type { Query } from './query.js';
import { videoTextDigest } from './video-digest.js';
import { dailyLineage } from './ai-lineage.js';
import { buildTopics } from './topics.js';
import { topicRelatedCache, withTopicCoverage, topicCoverage } from './topic-related.js';
export interface ReportService {
    channels(query?: Query, scope?: ChannelRankingScope): Promise<ChannelCollection>;
    channel(id: number): Promise<ChannelData>;
    videos(query?: Query,scope?:'taxonomy'): Promise<VideoCollection>;
    video(id: string): Promise<VideoData>;
    live(query?: Query): Promise<Collection<LiveRow>>;
    tags(query?: Query): Promise<Collection<TagRow>>;
    aiDays(query?: Query): Promise<AiDaysData>;
    aiEvent(id: number, event?: string): Promise<AiEventData>;
    /** Rule-matched other-channel videos for one daily topic, 30 per page. */
    topicRelated(id: number, event: string, page?: number): Promise<TopicRelatedData>;
    home(query?: Query): Promise<HomeData>;
    invalidateKeywordRanking(): void;
}
const channelSelect = sql `c.u_id,c.youtube_id,c.title,c.thumbnails,c.description,c.publishedAt,c.mtime,c.stime,c.ctime,
  CASE WHEN n.u_id IS NULL THEN c.viewCount ELSE n.viewCount END AS viewCount,CASE WHEN n.u_id IS NULL THEN c.subscriberCount ELSE n.subscriberCount END AS subscriberCount,
  CASE WHEN n.u_id IS NULL THEN c.videoCount ELSE n.videoCount END AS videoCount,n.view_week,n.view_month,n.sub_week,n.sub_month,n.video_week,n.video_month,n.views_pred_week,n.views_pred_month,n.tags,n.mtime AS count_mtime`;
export function reports(reader: Reader, clock: () => Date = () => new Date(), diagnostic?:HomeDiagnosticCallback,rankingPools?:RankedPoolClient,keywordStore?:KeywordWindowStore<KeywordWindows>,keywordSource?:KeywordSource,coverageReader?:Reader,trends?:TrendStore,lookup?:Lookup): ReportService {
    // Queue only distinct cache misses. Keep optional coverage work from
    // occupying all four report slots while it runs on the isolated reader.
    const eligibleTags=rankingMembership(trends,rankingPools,clock);
    const keywordReads=readQueue(4,20,4000),rankingReads=readQueue(4,20,4000);
    const makeVideoCache=()=>keywordVideoCache<VideoCollection>({maxPending:24,cacheable:(value,query)=>query.cursor===undefined&&value.totalStatus!=='unavailable'&&value.evidenceCoverage?.coverageStatus!=='unavailable'});
    // A long-running archive search must not consume the last slot for a
    // published leaderboard. Each lane still bounds pending work and bytes.
    let cachedKeywordVideos=makeVideoCache(),cachedRankingVideos=makeVideoCache(),revision:string|undefined;
    function checkPublication(){
        const next=trends?.publication()?.revision;
        if(next!==revision){
            revision=next;cachedHome=homeResultCache();cachedKeywordVideos=makeVideoCache();cachedRankingVideos=makeVideoCache();
        }
    }
    const readAggregate=keywordCoverage(reader,coverageReader,600);
    let cachedHome=homeResultCache();const cachedKeywordWindows=keywordWindowCache<KeywordWindows>(value=>[value.keywords,value.keywordToday].every(w=>w.status==='synchronized'&&w.exclusions?.youtubePolicyVersion===YOUTUBE_DISPLAY_POLICY_VERSION),{store:keywordStore});
    // InnoDB has no stored row count: the unfiltered archive total scans an index
    // (~0.8 s under load). It only grows with ingestion, so share it for 5 minutes.
    const cachedArchiveTotal=keywordVideoCache<number>({ttlMs:300_000,maxKeys:1,maxPending:1,maxBytes:4096,maxResultBytes:64});
    const archiveTotal = (listing=false) => cachedArchiveTotal({},undefined,async () => {
        const [row] = await reader.rows(sql`SELECT COUNT(*) AS total FROM urt_video v WHERE 1=1`,listing?{statementMs:10000,operation:'video-list-count'}:{statementMs:10000});
        const total = integer(row?.total);
        if (total===null || total<0) throw new DataQueryFailed('INVALID_VIDEO_COUNT');
        return total;
    });
    const names = async () => new Map((await reader.rows(sql `SELECT tag_id,tag_name FROM urt_tag ORDER BY tag_id`)).map(r => [integer(r.tag_id) ?? 0, text(r.tag_name)]));
    const channelWhere = (query: Query): SQL => {
        const term = search(query.q);
        return sql `(c.flag_del IS NULL OR c.flag_del<1) AND ${tagFilter(query)} ${term ? sql `AND (c.title LIKE ${term} ESCAPE '=' OR c.youtube_id LIKE ${term} ESCAPE '=')` : sql ``}`;
    };
    const channelsRows = async (query: Query = {}, scope: ChannelRankingScope = 'directory'): Promise<ChannelCollection> => {
        const { limit, offset } = page(query);
        const column=query.column===undefined||query.column===''?(scope==='tag'?'view_month':'view_week'):query.column;
        if(typeof column!=='string'||!CHANNEL_SORTS.some(([key])=>key===column))throw new BadQuery('Invalid channel sort column.');
        const min=query.min===undefined||query.min===''?(scope==='tag'?0:null):bounded(query.min,0,0,Number.MAX_SAFE_INTEGER);
        const minMetric=idList(query.or).length?'views':'subscribers',minColumn=minMetric==='views'?'viewCount':'subscriberCount';
        const metric=(key:string)=>['viewCount','subscriberCount','videoCount'].includes(key)&&scope==='directory'?sql`CASE WHEN n.u_id IS NULL THEN ${sql.identifier('c')}.${sql.identifier(key)} ELSE ${sql.identifier('n')}.${sql.identifier(key)} END`:sql`${sql.identifier('n')}.${sql.identifier(key)}`;
        const where=sql`${channelWhere(query)} ${scope==='tag'?sql`AND n.u_id IS NOT NULL`:sql``} ${min===null?sql``:sql`AND ${metric(minColumn)}>=${min}`}`;
        const order=metric(column);
        const [rows, count, tagNames] = await Promise.all([
            reader.rows(sql `SELECT ${channelSelect} FROM urt_channel c LEFT JOIN urt_count n ON n.u_id=c.u_id WHERE ${where} ORDER BY ${order} DESC,c.u_id LIMIT ${limit} OFFSET ${offset}`),
            reader.rows(sql `SELECT COUNT(*) AS total FROM urt_channel c LEFT JOIN urt_count n ON n.u_id=c.u_id WHERE ${where}`), names(),
        ]);
        return { rows: rows.map(r => channel(r, tagNames)), total: integer(count[0]?.total) ?? 0, limit, offset, ranking:{column:column as ChannelSort,scope,min,minMetric}, evidenceCoverage:{rankingColumn:column,minimum:min,minimumMetric:minMetric,rankingScope:scope} };
    };
    const videoRows = async (query: Query = {},requestedScope?:'taxonomy'): Promise<VideoCollection> => {
        const limit=bounded(query.limit,50,1,VIDEO_LIST_MAX),offset=bounded(query.offset,0,0,100000), term = search(query.q), ids = idList(query.channelIds),now=clock();
        if (ids.length > 20)
            throw new BadQuery('Select at most 20 channels.');
        const optional = (value: unknown) => value === '' ? undefined : value;
        const channelId = optional(query.channelId) === undefined ? null : positiveId(query.channelId);
        const from = dateFilter(optional(query.from)), to = dateFilter(optional(query.to));
        const exactWindow=utcPublicationWindow(query.since,query.until,now);
        const qualifiedEvidence=query.rankingPool!==undefined;
        if(qualifiedEvidence&&(query.rankingPool!=='early'||!exactWindow||!query.keyword))throw new BadQuery('Ranked evidence requires an early pool, exact window and keyword.');
        if(exactWindow&&(from||to||optional(query.days)!==undefined||optional(query.hours)!==undefined))throw new BadQuery('Exact UTC windows cannot be mixed with calendar or hours filters.');
        const hours = optional(query.hours) === undefined ? null : bounded(query.hours, 24, 1, 8760);
        const min = optional(query.min) === undefined ? null : bounded(query.min, 0, 0, Number.MAX_SAFE_INTEGER);
        const column = optional(query.column) ?? 'publishedAt';
        if (typeof column !== 'string' || !['publishedAt', 'viewCount', 'likeCount', 'commentCount'].includes(column)) throw new BadQuery('Invalid video sort column.');
        const keyword = query.keyword === undefined ? null : text(query.keyword);
        if (keyword !== null && (!keyword || keyword.length > 240))
            throw new BadQuery('Invalid vocabulary term.');
        if (from && to && from > to)
            throw new BadQuery('from must not follow to.');
        const days=keyword&&optional(query.days)!==undefined?bounded(query.days,7,1,90):null;
        // Bind every effective filter, including exact windows and ranking pools,
        // so a cursor cannot be replayed against a different result set.
        const published=keyword?trends?.publication():undefined;
        const filterDigest=videoFilterDigest({...(published?{revision:published.revision}:{}),scope:requestedScope??'general',column,channelId,channelIds:normalizedIdList(query.channelIds),all:normalizedIdList(query.tagid),any:normalizedIdList(query.or),not:normalizedIdList(query.not),term,from,to,since:exactWindow?.since??null,until:exactWindow?.until??null,rankingPool:qualifiedEvidence?query.rankingPool:null,hours,min,days,keyword});
        const cursor=query.cursor===undefined?null:decodeVideoCursor(query.cursor,now,filterDigest);
        if(cursor&&(column!=='publishedAt'||offset!==0))throw new BadQuery('Video cursors require publishedAt ordering and offset 0.');
        // Relative windows stay anchored to the first page across a cursor walk.
        const windowNow=cursor?new Date(cursor.anchor):now;
        const dayFrom=days===null?null:new Date(Date.parse(taipeiDate(windowNow))-days*86400000).toISOString().slice(0,10);
        const rankedIndex=qualifiedEvidence&&published?trends?.videoPath(published.slot):undefined;
        const pinned = keyword && !rankedIndex ? (await reader.rows(sql `SELECT c.run_id,JSON_UNQUOTE(JSON_EXTRACT(r.snapshot,'$.matchingRule')) AS matching_rule FROM ts_vocabulary_current c JOIN ts_vocabulary_runs r ON r.id=c.run_id AND r.status='published' WHERE c.source='https://tag.observe.tw' LIMIT 1`))[0] : undefined;
        const version=pinned?text(pinned.run_id)||null:null,rule=matchingRuleForSnapshot({matchingRule:pinned?.matching_rule??undefined});
        const lower=exactWindow?taipeiSql(new Date(exactWindow.since)):from?from+' 00:00:00':dayFrom?dayFrom+' 00:00:00':
            hours!==null?taipeiSql(new Date(+windowNow-hours*3600000)):undefined;
        const upper=exactWindow?taipeiSql(new Date(exactWindow.until)):to?taipeiSql(new Date(Date.parse(to+'T00:00:00+08:00')+86400000)):undefined;
        const indexPath=trends?.videoPath(published?.slot);
        const recent=keyword&&indexPath&&(!qualifiedEvidence||published)?recentCandidates(indexPath,keyword,lower,upper,qualifiedEvidence):undefined;
        if(rankedIndex&&!recent){
            countReport('rankingOutsideIndex');
            throw new DataSourceUnavailable();
        }
        const scope = sql `${tagFilter(query)} ${requestedScope==='taxonomy'?sql`AND n.u_id IS NOT NULL`:sql``}
      ${channelId === null ? sql `` : sql `AND v.u_id=${channelId}`}
      ${ids.length ? sql `AND v.u_id IN (${sql.join(ids.map(v => sql `${v}`), sql `, `)})` : sql ``}
      ${term ? sql `AND (v.title LIKE ${term} ESCAPE '=' OR v.description LIKE ${term} ESCAPE '=')` : sql ``}
      ${exactWindow&&!recent?.ranked?sql`AND v.publishedAt>=${taipeiSql(new Date(exactWindow.since))} AND v.publishedAt<${taipeiSql(new Date(exactWindow.until))}`:sql``}
      ${from ? sql `AND v.publishedAt>=${from + ' 00:00:00'}` : sql ``}
      ${to ? sql `AND v.publishedAt<=${to + ' 23:59:59'}` : sql ``}
      ${hours === null ? sql `` : sql `AND v.publishedAt>=${taipeiSql(new Date(windowNow.getTime() - hours * 3600000))}`}
      ${min === null ? sql `` : sql `AND v.viewCount>=${min}`}
      ${dayFrom===null?sql``:sql`AND v.publishedAt>=${dayFrom+' 00:00:00'} AND v.publishedAt<=${taipeiDate(windowNow)+' 23:59:59'}`} ${cursor?sql`AND v.pk<=${cursor.maxPk}`:sql``}`;
        if(recent&&published&&recent.version!==published.version)throw new DataSourceUnavailable();
        const listingVersion=recent?.version??version;
        if(cursor&&cursor.vocabulary!==listingVersion)throw new BadQuery('Vocabulary changed; restart video pagination.');
        if (keyword && !listingVersion)
            return { rows: [], total: 0, hasNext:false,totalStatus:'exact',limit, offset,...(column==='publishedAt'?{nextCursor:null}:{}), evidenceCoverage: { status: 'not-synchronized', vocabularyVersion: null } };
        const fresh = recent ? sql`BINARY m.source_text_sha256=BINARY ${videoTextDigest()}` : sql `m.rule_version=${rule} AND m.source_pk=v.pk AND BINARY m.source_text_sha256=BINARY ${videoTextDigest()}`;
        // utf8mb4_bin still uses PAD SPACE equality; an upstream label with a
        // trailing space must not match another exact vocabulary identity.
        const includeArchive=!recent || !lower || lower<recent.from;
        let identities=keyword&&version&&includeArchive?await maintainedKeywordIdentities(reader,version,keyword):[];
        if(qualifiedEvidence&&recent&&trends&&published){
            if(!lower||lower<recent.from||!upper||upper>recent.until){
                countReport('rankingOutsideIndex');
                throw new DataSourceUnavailable();
            }
            const current=trends.rankingInputs()!;
            const pool=Object.values(current.pools).find(p=>p.provenance.window.since===exactWindow!.since&&p.provenance.window.until===exactWindow!.until);
            const keys=pool?new Set(pool.entries.map(e=>e.tag)):await eligibleTags(exactWindow!);
            if(!trends.aliases(keyword!).some(a=>keys.has(a.term)&&!tagDisplayExclusion(a.term)&&!current.excluded.includes(a.key)))
                recent.candidates=[];
        } else if(qualifiedEvidence){
            const qualified=await eligibleTags(exactWindow!);
            const adminExcluded=await rankingDisplayExclusions(reader);
            identities=identities.filter(identity=>qualified.has(identity.term)&&!tagDisplayExclusion(identity.term)&&!adminExcluded.has(identity.key));
        }
        // For common terms a short calendar window is cheaper than reading
        // the entire evidence history. This probe chooses a plan, never a count.
        const termRange=sql`vocabulary_version=${version} AND term_key IN (${sql.join(identities.map(i=>sql`${i.key}`),sql`,`)})`;
        const wideKeyword=async(extended=false)=>identities.length>0 && (await reader.rows(sql`SELECT 1 AS wide_keyword FROM ts_video_tag_evidence
            WHERE ${termRange}
            LIMIT 1 OFFSET ${extended?sql`65536`:sql`8192`}`)).length>0;
        // Only switch longer windows to the publication range for very common
        // terms. The covering probe is a cost hint, never a membership test.
        const calendarSpan=days??(from&&to?(Date.parse(to)-Date.parse(from))/86400000:null);
        const extended=calendarSpan!==null && calendarSpan>7 && calendarSpan<=90;
        const byDate=!recent && keyword && calendarSpan!==null && calendarSpan<=90 && await wideKeyword(extended);
        // The match key is unique. EXISTS avoids duplicates across aliases,
        // fields and offsets. Check the digest only after an exact evidence hit.
        const marker=sql`STRAIGHT_JOIN ts_video_tag_matches m ON m.video_id=CONVERT(v.videoId USING ascii)
            AND BINARY m.video_id=BINARY v.videoId AND m.vocabulary_version=${version}
            AND m.rule_version=${rule} AND m.source_pk=v.pk`;
        const verified=sql`CASE WHEN EXISTS(SELECT 1 FROM ts_video_tag_evidence e
            WHERE e.video_id=m.video_id AND BINARY e.video_id=BINARY m.video_id
              AND e.vocabulary_version=${version} AND e.rule_version=${rule}
              AND ${keywordIdentityPredicate(identities)})
            THEN (${fresh} AND ${latestKeywordVideo()}) ELSE FALSE END`;
        const where = sql`${scope} ${byDate ? sql`AND ${verified}` : keyword ? sql`AND ${fresh} AND ${latestKeywordVideo()}` : sql``}`;
        // Keep the index boundary and membership queries unchanged. Only a text
        // search needs description context. LOCATE uses the raw needle (not the
        // escaped LIKE pattern). The UI verifies the literal text before marking it.
        const snippet=term ? sql`,CASE WHEN LOCATE(${query.q},v.description)>0
            THEN SUBSTRING(v.description,GREATEST(1,LOCATE(${query.q},v.description)-24),160)
            ELSE '' END AS description` : sql``;
        const fields=sql`v.pk,v.videoId,v.u_id,LEFT(v.channelId,128) AS channelId,LEFT(v.channelTitle,256) AS channelTitle,LEFT(v.title,512) AS title,LEFT(v.thumbnails,2048) AS thumbnails,${recent?.ranked?sql`page_keys.published AS publishedAt`:sql`v.publishedAt`},v.viewCount,v.likeCount,v.commentCount,v.dislikeCount,v.mtime,v.ctime,LEFT(n.tags,4096) AS tags${snippet}`;
        const order=sql`${sql.identifier('v')}.${sql.identifier(column)} DESC,v.pk DESC`;
        // Positive membership excludes channels without a count row. Start on this
        // small table so an empty intersection never walks the publication index.
        const positiveTags=idList(query.tagid).length>0||idList(query.or).length>0;
        const taggedScope=requestedScope==='taxonomy'||positiveTags||idList(query.not).length>0;
        const byChannel=sql`FROM urt_count n STRAIGHT_JOIN urt_video v ON v.u_id=n.u_id`;
        const indexedTags=!keyword && positiveTags && !term;
        const plainHistory=!recent && !!keyword && !cursor && column==='publishedAt' && !term && !taggedScope &&
           channelId===null && !ids.length && !exactWindow && !from && !to &&
           hours===null && min===null && dayFrom===null;
        // The version_term index also carries the evidence PK (including video_id).
        // Reject unrelated videos from that narrow range before the random marker
        // and full evidence reads. The range is only a superset: verified still
        // checks exact bytes, rule, latest identity and the current source digest.
        let source=byDate ? sql`FROM urt_video v
            STRAIGHT_JOIN (SELECT DISTINCT BINARY video_id AS video_id FROM ts_video_tag_evidence WHERE ${termRange}) term_ids
                ON term_ids.video_id=BINARY v.videoId
            ${marker} LEFT JOIN urt_count n ON n.u_id=v.u_id`
            : keyword ? keywordCandidateSource(version!,identities,rule,plainHistory && offset+limit>512,recent) : sql`FROM urt_video v LEFT JOIN urt_count n ON n.u_id=v.u_id`;
        let pageTotal:number|null|undefined;
        // Select a prefix in the requested order, anchored at the cursor if
        // present. Apply all filters and verify evidence before the offset.
        // One extra survivor proves this page, never the total or a last page.
        let windowPage:{rows:Row[];hasNext:true}|undefined;
        // Archive rows precede the index window in time. For a common term,
        // one extra verified recent hit proves a newest-first page without
        // scanning years of evidence. Fall back for sparse or deep pages.
        let indexedPage:Row[]|undefined;
        if(recent && identities.length && column==='publishedAt' && offset+limit<=512 &&
            recent.candidates.length>offset+limit && await wideKeyword()){
            const indexed=keywordCandidateSource(version!,[],rule,false,recent);
            const boundary=cursor?sql`AND (v.publishedAt<${cursor.publishedAt} OR (v.publishedAt=${cursor.publishedAt} AND v.pk<${cursor.pk}))`:sql``;
            const page=await reader.rows(sql`SELECT ${fields} FROM (
                SELECT STRAIGHT_JOIN v.pk ${indexed} WHERE ${where} ${boundary}
                ORDER BY ${order} LIMIT ${limit+1} OFFSET ${offset}
            ) recent_keys STRAIGHT_JOIN urt_video v ON v.pk=recent_keys.pk
            LEFT JOIN urt_count n ON n.u_id=v.u_id ORDER BY ${order}`,{operation:'keyword-video-page'});
            if(page.length>limit) indexedPage=page.slice(0,limit);
        }
        const selection=async():Promise<{rows:Row[];hasNext:boolean}>=>{
            if(indexedPage) return {rows:indexedPage,hasNext:true};
            // Keyset continuation: DESC publishedAt then pk, NULL publication last.
            // It takes the same boundary path as offset pages: on its own the
            // predicate matches nearly the whole archive, and the publishedAt,pk
            // order then filesorts every full-width row (~2 s in Production).
            const after=!cursor?null:cursor.publishedAt===null?sql`v.publishedAt IS NULL AND v.pk<${cursor.pk}`:sql`(v.publishedAt<${cursor.publishedAt} OR (v.publishedAt=${cursor.publishedAt} AND v.pk<${cursor.pk}) OR v.publishedAt IS NULL)`;
            const seek=recent?.ranked&&cursor
                ?sql`(m.published<${cursor.publishedAt} OR (m.published=${cursor.publishedAt} AND v.pk<${cursor.pk}))`
                :after;
            const filter=seek?sql`${where} AND (${seek})`:where;
            if(term&&!keyword&&lookup){
                const input={text:query.q as string,lower,upper,channels:channelId===null?ids:[channelId],
                    before:cursor?.publishedAt,maxPk:cursor?.maxPk};
                const match=await lookup(input);
                if(match&&!match.broad){
                    countReport('searchIndexed');
                    return indexedSearch(reader,match,fields,filter,order,column,limit,offset);
                }
                if(match?.broad&&column!=='publishedAt'&&offset+limit<1000){
                    const page=await metricSearchPrefix(reader,fields,filter,order,limit,offset);
                    if(page){countReport('searchPrefix');return page;}
                }
                // For a broad term, prove a newest-first page in a smaller
                // index range before considering an unbounded LIKE scan. A
                // sparse prefix never proves a last page or an empty result.
                if(match?.broad&&column==='publishedAt'){
                    const end=[upper,cursor?.publishedAt].filter((v):v is string=>!!v).sort()[0];
                    const anchor=end?Date.parse(end.replace(' ','T')+'+08:00'):+windowNow;
                    // Start with a wider interval on deep pages. Keep the
                    // same SQL tail, filters and PK tie-break at every depth.
                    const deep=offset+limit>1000;
                    for(const days of (deep?[90,365,1460]:[14,90,365,1460])){
                        const start=taipeiSql(new Date(anchor-days*86400000));
                        if(lower&&start<=lower)break;
                        const prefix=await lookup({...input,lower:start});
                        if(!prefix||prefix.broad)break;
                        const page=await indexedSearch(reader,prefix,fields,sql`${filter} AND v.publishedAt>=${start}`,order,column,limit,offset);
                        if(page.hasNext){countReport('searchPrefix');return page;}
                    }
                    countReport(deep?'searchDeepFallback':'searchSparseFallback');
                }
                countReport(!match?'searchIndexUnavailable':'searchBroadFallback');
            }
            if(extended && byDate && column==='publishedAt' && !term && offset+limit<=512){
                const rows=await reader.rows(sql`SELECT ${fields} FROM (
                    SELECT STRAIGHT_JOIN v.pk
                    FROM (SELECT v.pk FROM urt_video v WHERE v.publishedAt>=${(dayFrom??from)+' 00:00:00'}
                        AND v.publishedAt<=${(dayFrom?taipeiDate(windowNow):to)+' 23:59:59'}
                        ${after?sql`AND (${after})`:sql``} ORDER BY v.publishedAt DESC,v.pk DESC LIMIT 8192) window_keys
                    STRAIGHT_JOIN urt_video v ON v.pk=window_keys.pk
                    ${marker} LEFT JOIN urt_count n ON n.u_id=v.u_id
                    WHERE ${scope} AND ${verified}
                    ORDER BY ${order} LIMIT ${limit+1} OFFSET ${offset}
                ) page_keys STRAIGHT_JOIN urt_video v ON v.pk=page_keys.pk
                LEFT JOIN urt_count n ON n.u_id=v.u_id ORDER BY ${order}`,{operation:'keyword-video-page'});
                if(rows.length>limit){
                    windowPage={rows:rows.slice(0,limit),hasNext:true};
                    return windowPage;
                }
            }
            // A bounded covering-index probe only chooses the plan. Repeated
            // evidence is not a count of videos. Rare terms keep the exact path.
            if(plainHistory && offset+limit<=512 && await wideKeyword()){
                // The newest PKs in exactly the requested order form a prefix
                // of the whole archive. Resolve all membership predicates in the
                // same statement before the real offset. An older row cannot
                // precede any verified survivor, even for equal timestamps.
                const rows=await reader.rows(sql`SELECT ${fields} FROM (
                    SELECT STRAIGHT_JOIN v.pk
                    FROM (SELECT pk FROM urt_video ORDER BY publishedAt DESC,pk DESC LIMIT 8192) recent_keys
                    STRAIGHT_JOIN urt_video v ON v.pk=recent_keys.pk
                    ${marker} WHERE ${verified}
                    ORDER BY ${order} LIMIT ${limit+1} OFFSET ${offset}
                ) page_keys STRAIGHT_JOIN urt_video v ON v.pk=page_keys.pk
                LEFT JOIN urt_count n ON n.u_id=v.u_id ORDER BY ${order}`,
                {operation:'keyword-video-page',statementMs:10000});
                if(rows.length>limit){
                    pageTotal=null;
                    return {rows:rows.slice(0,limit),hasNext:true};
                }
                // Never infer a last page, empty result or total from a prefix.
            }
            // Sparse channel tags can walk the entire metric index looking
            // for one more row. For a dense category a verified prefix is
            // enough. Otherwise enumerate only videos of eligible channels.
            // Keep ties deterministic and never infer a total from the prefix.
            if(indexedTags&&offset+limit<=1000&&!cursor&&!lower&&!upper&&channelId===null&&!ids.length){
                const rows=await reader.rows(sql`SELECT ${fields} FROM (
                    SELECT v.pk FROM urt_video v ORDER BY ${order} LIMIT 8192
                ) ranked STRAIGHT_JOIN urt_video v ON v.pk=ranked.pk
                STRAIGHT_JOIN urt_count n ON n.u_id=v.u_id
                WHERE ${filter} ORDER BY ${order} LIMIT ${limit+1} OFFSET ${offset}`,
                    {operation:'taxonomy-video-page'});
                if(rows.length>limit)return {rows:rows.slice(0,limit),hasNext:true};
            }
            // Materialize only page keys, then hydrate within the same statement.
            // Count keyword matches before cursor filtering (as for the separate count).
            if(indexedTags || keyword){
                const together=keyword && !cursor && !term;
                const rankedOrder=recent?.ranked&&column==='publishedAt';
                const page=sql`SELECT ${keyword?sql`STRAIGHT_JOIN `:sql``}v.pk ${recent?.ranked?sql`,m.published`:sql``} ${together?sql`,COUNT(*) OVER() AS matched_total`:sql``}
                    ${indexedTags?byChannel:source} WHERE ${filter}
                    ORDER BY ${rankedOrder?sql`m.published DESC,v.pk DESC`:order} LIMIT ${limit+1} OFFSET ${offset}`;
                const rows=await reader.rows(sql`SELECT ${fields} ${together?sql`,page_keys.matched_total`:sql``}
                    FROM (${page}) page_keys STRAIGHT_JOIN urt_video v ON v.pk=page_keys.pk
                    LEFT JOIN urt_count n ON n.u_id=v.u_id ORDER BY ${rankedOrder?sql`page_keys.published DESC,v.pk DESC`:order}`,
                    {operation:keyword?'keyword-video-page':'taxonomy-video-page',statementMs:keyword?10000:5000});
                if(together && rows.length){
                    const n=integer(rows[0]!.matched_total);
                    if(n===null || n<offset+rows.length)throw new DataQueryFailed('INVALID_VIDEO_COUNT');
                    pageTotal=n;
                }else if(together && !offset)pageTotal=0;
                return {rows:rows.slice(0,limit),hasNext:rows.length>limit};
            }
            // Walk the publication index once, materializing only keys. The
            // implicit InnoDB PK suffix preserves ties. Older plans scanned the
            // same substring range twice and sorted full-width video rows.
            if(trends && column==='publishedAt' && !keyword){
                const rows=await reader.rows(sql`SELECT ${fields} FROM (
                    SELECT STRAIGHT_JOIN v.pk ${source} WHERE ${filter}
                    ORDER BY ${order} LIMIT ${limit+1} OFFSET ${offset}
                ) page_keys STRAIGHT_JOIN urt_video v ON v.pk=page_keys.pk
                LEFT JOIN urt_count n ON n.u_id=v.u_id ORDER BY ${order}`,
                    {operation:term?'video-search-page':'video-list-page'});
                return {rows:rows.slice(0,limit),hasNext:rows.length>limit};
            }
            if(!keyword&&!term&&column!=='publishedAt'&&(channelId!==null||ids.length)){
                // Compare covering indexes before fetching hundreds of
                // thousands of full records for a large channel. Materialize
                // the owner PKs (unlimited LIMIT prevents derived merging).
                // Only an extra survivor proves the exact page in this prefix.
                if(channelId!==null&&!ids.length&&!taggedScope&&!lower&&!upper&&min===null&&offset+limit<=1000){
                    const metric=sql.identifier(column);
                    const prefix=await reader.rows(sql`SELECT ${fields} FROM (
                        SELECT ranked.pk FROM (
                            SELECT pk,${metric} FROM urt_video ORDER BY ${metric} DESC,pk DESC LIMIT 131072
                        ) ranked STRAIGHT_JOIN (
                            SELECT pk FROM urt_video WHERE u_id=${channelId} LIMIT 18446744073709551615
                        ) matching ON matching.pk=ranked.pk
                        ORDER BY ranked.${metric} DESC,ranked.pk DESC LIMIT ${limit+1} OFFSET ${offset}
                    ) page_keys STRAIGHT_JOIN urt_video v ON v.pk=page_keys.pk
                    LEFT JOIN urt_count n ON n.u_id=v.u_id ORDER BY ${order}`,{operation:'video-list-page'});
                    if(prefix.length>limit)return {rows:prefix.slice(0,limit),hasNext:true};
                }
                // A global metric index can scan millions of unrelated rows
                // for a small channel. Sort only the matching owner keys.
                // Adding zero preserves integer order and the NULL tail while
                // preventing the optimizer from choosing an ordered index walk.
                const rows=await reader.rows(sql`SELECT ${fields} FROM (
                    SELECT STRAIGHT_JOIN v.pk ${source} WHERE ${filter}
                    ORDER BY v.${sql.identifier(column)}+0 DESC,v.pk DESC LIMIT ${limit+1} OFFSET ${offset}
                ) page_keys STRAIGHT_JOIN urt_video v ON v.pk=page_keys.pk
                LEFT JOIN urt_count n ON n.u_id=v.u_id ORDER BY ${order}`,{operation:'video-list-page'});
                return {rows:rows.slice(0,limit),hasNext:rows.length>limit};
            }
            // The single-column metric index can stop at the requested boundary.
            // Include every tie at that boundary before applying the original pk
            // tie-break; sorting only the first N metric rows would lose ties.
            const metric=sql`${sql.identifier('v')}.${sql.identifier(column)}`;
            const boundary=(await reader.rows(sql`SELECT MIN(boundary.sort_value) AS cutoff,COUNT(*) AS selected,COALESCE(SUM(boundary.sort_value IS NULL),0) AS nulls FROM (SELECT STRAIGHT_JOIN ${metric} AS sort_value ${source} WHERE ${filter} ORDER BY ${metric} DESC LIMIT ${offset+limit+1}) boundary`,{operation:term?'video-search-boundary':'video-list-boundary'}))[0];
            const selected=integer(boundary?.selected),nulls=integer(boundary?.nulls);
            if(selected===null||nulls===null||selected<0||selected>offset+limit+1||nulls<0||nulls>selected)throw new DataQueryFailed('INVALID_VIDEO_BOUNDARY');
            if(selected<=offset)return {rows:[],hasNext:false};
            const cutoff=boundary?.cutoff;
            if(cutoff===null&&nulls!==selected||cutoff===undefined)throw new DataQueryFailed('INVALID_VIDEO_BOUNDARY');
            // DESC sorts NULL last. If the boundary includes NULL, retain those
            // ties as well; a large tie partition is still subject to the SQL deadline.
            const range=cutoff===null?sql`${metric} IS NULL`:nulls?sql`(${metric}>=${cutoff} OR ${metric} IS NULL)`:sql`${metric}>=${cutoff}`;
            // Recheck source text/taxonomy/evidence: Laravel may update between
            // statements. No cross-statement source snapshot is claimed.
            const rows=await reader.rows(sql`SELECT ${fields} ${source} WHERE ${filter} AND ${range} ORDER BY ${order} LIMIT ${limit+1} OFFSET ${offset}`,{operation:term?'video-search-page':'video-list-page'});
            return {rows:rows.slice(0,limit),hasNext:rows.length>limit};
        };
        const count=async():Promise<{total:number|null;totalStatus:VideoCollection['totalStatus']}>=>{
            if(windowPage){
                // Keep month-long reads inside the old ten-second page budget.
                // Longer counts serialize with coverage on the isolated reader.
                const result=await readAggregate(sql`SELECT COUNT(*) AS total ${source} WHERE ${where}`,
                    calendarSpan!==null && calendarSpan>31,'keyword-video-count');
                const n=integer(result?.[0]?.total);
                // A concurrent deletion or an older cached count must not
                // produce a smaller total than the page we just verified.
                if(n===null || n<offset+windowPage.rows.length+1)return {total:null,totalStatus:'unavailable'};
                return {total:n,totalStatus:'exact'};
            }
            if(indexedPage) return {total:null,totalStatus:'not-computed'};
            // Exact substring counts require scanning the full text table and can
            // exceed the production deadline. Never invent a total from page size.
            if(pageTotal===null)return {total:null,totalStatus:'not-computed'};
            if(pageTotal!==undefined)return {total:pageTotal,totalStatus:'exact'};
            if(term)return {total:null,totalStatus:'not-computed'};
            // urt_count.u_id is unique, so the LEFT JOIN cannot change the count
            // unless the predicate reads n.*. MariaDB eliminates the join but then
            // scans every urt_video index entry (~1.2 s). Without it the unfiltered
            // total is still an index scan on InnoDB, so it comes from cachedArchiveTotal.
            const tagScoped=taggedScope;
            const countSource=indexedTags?byChannel:keyword||tagScoped?source:sql`FROM urt_video v`;
            const unfiltered=!keyword&&!tagScoped&&channelId===null&&!ids.length&&!exactWindow&&!from&&!to&&hours===null&&min===null&&dayFrom===null&&!cursor;
            const statement=sql`SELECT COUNT(*) AS total ${countSource} WHERE ${where}`;
            if(!keyword&&coverageReader&&from&&to&&Date.parse(to)-Date.parse(from)>=90*86400000){
                const rows=await readAggregate(statement,true,'video-list-count');
                const n=integer(rows?.[0]?.total);
                return n===null?{total:null,totalStatus:'unavailable'}:{total:n,totalStatus:'exact'};
            }
            const total=async()=>integer((await reader.rows(statement,{operation:keyword?'keyword-video-count':'video-list-count'}))[0]?.total)??0;
            try{return {total:unfiltered?await archiveTotal(true):await total(),totalStatus:'exact'};}
            catch(error){if(error instanceof DataSourceUnavailable)return {total:null,totalStatus:'unavailable'};throw error;}
        };
        // The unbounded historical coverage scan is independent of the indexed
        // keyword result and can hash every description in the archive. Do not
        // run it on a public cache miss; a bounded period can request coverage.
        const omitHistoricalCoverage=!!recent||!!keyword&&!from&&!dayFrom&&!exactWindow&&hours===null&&channelId===null;
        const coverage=async():Promise<Row[]|null>=>{
            if(!keyword)return [];
            if(omitHistoricalCoverage)return null;
            // Only consider grouping IDs for a dense, unfiltered 90-day read.
            // Integer PK span bounds the archive size even when IDs have gaps.
            // This test selects a plan only. Never scope newer copies by date or cursor.
            const wide=days===90 && !taggedScope && channelId===null && !ids.length &&
                !term && !exactWindow && !from && !to && hours===null && min===null;
            const versions=wide?sql`WITH versions AS (SELECT pk,videoId FROM urt_video) `:sql``;
            // Byte-identical IDs always collide under the column collation.
            // Recheck collisions byte-for-byte, including PAD SPACE ties.
            const latest=wide?sql`(((SELECT COUNT(*) FROM urt_video v WHERE ${scope})*2 >=
                (SELECT MAX(pk)-MIN(pk)+1 FROM urt_video)
                AND v.videoId NOT IN (SELECT a.videoId FROM urt_video a GROUP BY a.videoId HAVING COUNT(*)>1))
                OR NOT EXISTS (SELECT 1 FROM versions newer WHERE ${newerKeywordVideo}))`:sql`newer.pk IS NULL`;
            // Group by the single freshness check, preserving SQL NULL separately
            // from both a stale match (0) and an absent marker (-1).
            // Large calendar scans can outlast the request statement deadline.
            // A channel filter typically reduces the range to a few hundred rows.
            const large=channelId===null && !ids.length &&
                (days!==null?days>21:hours!==null?hours>21*24:exactWindow?
                    Date.parse(exactWindow.until)-Date.parse(exactWindow.since)>21*86400000:
                    !!from && Date.parse(to??taipeiDate(windowNow))-Date.parse(from)>=21*86400000);
            return readAggregate(sql`SELECT COALESCE(SUM(n),0) AS sourceVideos,
                COALESCE(SUM(IF(match_state=-1,n,0)),0) AS unprocessedVideos,
                COALESCE(SUM(IF(match_state=1,n,0)),0) AS freshVideos,
                COALESCE(SUM(IF(match_state=0,n,0)),0) AS staleVideos
                FROM (${versions}SELECT CASE WHEN m.video_id IS NULL THEN -1 ELSE (${fresh}) END AS match_state,COUNT(*) AS n
                    FROM urt_video v LEFT JOIN urt_count n ON n.u_id=v.u_id
                    ${wide?sql``:sql`LEFT JOIN urt_video newer ON ${newerKeywordVideo}`}
                    LEFT JOIN ts_video_tag_matches m ON m.video_id=CONVERT(v.videoId USING ascii)
                      AND BINARY m.video_id=BINARY v.videoId AND m.vocabulary_version=${version}
                    WHERE ${scope} AND ${latest} GROUP BY match_state) coverage_counts`,large);
        };
        // An empty offset page has no window row to carry the total. Only then
        // issue the separate count. Cursor counts retain their original scope.
        const selectedPage=selection();
        let [selected, counted, coverageRows] = await Promise.all([selectedPage,
            keyword && !term && (!cursor || (extended && byDate)) ? selectedPage.then(count) : count(),coverage()]);
        let edits:Awaited<ReturnType<typeof verifyRankedEdits>>|undefined;
        const unfilteredRanking=recent?.ranked&&!term&&!taggedScope&&channelId===null&&!ids.length&&min===null;
        if(recent?.ranked&&trends&&keyword&&(!unfilteredRanking||counted.total!==recent.candidates.length)){
            edits=await verifyRankedEdits(reader,trends,recent,keyword,source,now);
            if(edits.size){
                source=keywordCandidateSource(version!,[],rule,false,recent);
                pageTotal=undefined;
                selected=await selection();
                counted=await count();
            }
        }
        const {rows,hasNext}=selected,{total,totalStatus}=counted;
        let nextCursor:string|null=null;
        if(column==='publishedAt'&&hasNext&&rows.length){
            const last=rows.at(-1)!;
            // Capture a cheap global PK ceiling only when a first continuation
            // exists. Exhausted/empty offset pages need no additional SQL. This
            // bounds later inserts, not updates or a transactionally frozen snapshot.
            const maxPk=cursor?.maxPk??(await reader.rows(sql`SELECT CAST(MAX(pk) AS CHAR) AS cursor_max_pk FROM urt_video`,{operation:keyword?'keyword-video-cursor':'video-list-cursor'}))[0]?.cursor_max_pk;
            try{
                // Already-returned rows may have been deleted before MAX(pk).
                const ceiling=rows.reduce((max,row)=>{const pk=cursorPk(row.pk);return BigInt(pk)>BigInt(max)?pk:max;},cursorPk(maxPk??last.pk));
                nextCursor=encodeVideoCursor({v:1,publishedAt:cursorTimestamp(last.publishedAt),pk:cursorPk(last.pk),maxPk:ceiling,anchor:cursor?.anchor??now.toISOString(),filters:filterDigest,vocabulary:listingVersion});
            }
            catch{throw new DataQueryFailed('INVALID_VIDEO_CURSOR_BOUNDARY');}
        }
        const c = coverageRows?.[0];
        const listingScope=keyword?'keyword':requestedScope??(channelId!==null?'channel':idList(query.tagid).length||idList(query.or).length||idList(query.not).length?'taxonomy':'general');
        const enriched=await enrichVideoListings(reader,rows,listingScope,listingScope==='taxonomy'?await names():new Map());
        if(keyword && recent && trends) {
            const archive=await enrichIndexedEvidence(reader,rows,enriched,indexPath!,recent,keyword,edits);
            if(version) await enrichKeywordEvidence(reader,archive,version,rule,identities);
        } else if(keyword&&version)await enrichKeywordEvidence(reader,enriched,version,rule,identities);
        if(published&&trends?.publication()?.revision!==published.revision)throw new DataSourceUnavailable();
        return { rows: enriched, total,hasNext,totalStatus, limit, offset,...(column==='publishedAt'?{nextCursor}:{}),evidenceCoverage:{totalStatus,...(keyword? { status: 'synchronized', vocabularyVersion: listingVersion,
            ...(unfilteredRanking&&recent?{rankingSnapshotVideos:recent.candidates.length}:{}),
            ...(recent?{archiveVersion:includeArchive?version:null,indexedFrom:recent.from,indexedUntil:recent.until,indexedVideos:recent.videos,indexedAt:recent.matchedAt}:{}),
            coverageStatus:recent&&lower?'partial':omitHistoricalCoverage?'not-calculated':coverageRows===null?'unavailable':'available',sourceVideos:coverageRows===null?null:integer(c?.sourceVideos) ?? 0, freshVideos:coverageRows===null?null:integer(c?.freshVideos) ?? 0, staleVideos:coverageRows===null?null:integer(c?.staleVideos) ?? 0, unprocessedVideos:coverageRows===null?null:integer(c?.unprocessedVideos) ?? 0, keywordMatchedVideos: total }:{})} };
    };
    const liveRows = (query: Query = {}) => currentLive(reader,query,clock,names);
    const tagRows = async (query: Query = {}): Promise<Collection<TagRow>> => {
        const { limit, offset } = page(query), tagNames = await names();
        const sortKeys = {num:'channels',total:'weeklyViews',ave:'average',median:'median'} as const;
        const sort = query.sort === undefined || query.sort === '' ? 'num' : query.sort;
        if (typeof sort !== 'string' || !Object.hasOwn(sortKeys, sort)) throw new BadQuery('Invalid category sort.');
        const sortKey = sortKeys[sort as keyof typeof sortKeys];
        const counts = await reader.rows(sql `SELECT tags,view_week FROM urt_count WHERE view_week>=${bounded(query.min === '' ? undefined : query.min, 10, 0, 2147483647)} ORDER BY u_id LIMIT 100001`);
        if (counts.length > 100000) throw Object.assign(new Error('Category aggregation exceeds 100000 channels.'),{statusCode:422});
        const values = new Map<number, number[]>();
        for (const row of counts) {
            const views = integer(row.view_week);
            if (views === null || views < 0) throw Object.assign(new Error('Category views exceed safe precision.'),{statusCode:422});
            for (const id of tagIds(row.tags)) {
                const bucket = values.get(id) ?? []; bucket.push(views); values.set(id, bucket);
            }
        }
        const rows = [...values].map(([id, views]) => { views.sort((a, b) => a - b); const sum = views.reduce((a, b) => a + b, 0), middle = Math.floor(views.length / 2); return { id, name: tagNames.get(id) ?? String(id), kind: 'channel' as const, channels: views.length, weeklyViews: sum, average: sum / views.length, median: views.length % 2 ? views[middle]! : ((views[middle - 1] ?? 0) + (views[middle] ?? 0)) / 2 }; });
        if (rows.some(row => !Number.isSafeInteger(row.weeklyViews))) throw Object.assign(new Error('Category sum exceeds safe precision.'),{statusCode:422});
        rows.sort((a, b) => b[sortKey] - a[sortKey] || a.id - b.id);
        return { rows: rows.slice(offset, offset + limit), total: rows.length, limit, offset };
    };
    const aiDays = async (query: Query = {}) => readAiDaily(reader,query);
    const relatedDay = topicRelatedCache(reader, clock);
    const api: ReportService = {
        channels: channelsRows,
        videos: (query={},scope)=>{
            if(query.keyword===undefined)return videoRows(query,scope);
            checkPublication();
            const ranked=query.rankingPool==='early'&&revision;
            const cache=ranked?cachedRankingVideos:cachedKeywordVideos;
            const read=()=>(ranked?rankingReads:keywordReads)(()=>videoRows(query,scope));
            const before=revision;
            return cache(query,scope,read).catch(error=>{
                // A swap can invalidate both the SQLite slot and the aliases.
                // Retry once through the new cache, never replay a bound cursor.
                if(!(error instanceof DataSourceUnavailable)||!before||query.cursor!==undefined||
                    trends?.publication()?.revision===before)throw error;
                checkPublication();
                countReport('rankingRevisionRetry');
                return (ranked?cachedRankingVideos:cachedKeywordVideos)(query,scope,read);
            });
        },
        live: liveRows, tags: tagRows, aiDays,
        channel: async (id) => {
            const r = (await reader.rows(sql `SELECT ${channelSelect} FROM urt_channel c LEFT JOIN urt_count n ON n.u_id=c.u_id WHERE c.u_id=${id} AND (c.flag_del IS NULL OR c.flag_del<1) LIMIT 1`))[0];
            if (!r)
                throw new NotFound();
            const [aiSummary,dailySummary,trend,videos,tagNames,nameHistory]=await Promise.all([optionalChannelAi(reader,id,'overview'),optionalChannelAi(reader,id,'daily'),reader.rows(sql`SELECT EXISTS(SELECT 1 FROM urt_log WHERE u_id=${id} LIMIT 1) AS present`),videoRows({channelId:String(id),limit:'50'}),names(),channelNameHistory(reader,id)]);
            return { channel:channel(r,tagNames),videos:videos.rows,aiSummary,dailySummary,trendAvailable:integer(trend[0]?.present)===1,nameHistory };
        },
        video: async (id) => {
            const r = (await reader.rows(sql `SELECT * FROM urt_video WHERE videoId=${id} AND BINARY videoId=BINARY ${id} ORDER BY pk DESC LIMIT 1`))[0];
            if (!r)
                throw new NotFound();
            const [durations, logs, liveLogs,comments] = await Promise.all([reader.rows(sql `SELECT duration,caption FROM urt_video_duration WHERE videoId=${id} AND BINARY videoId=BINARY ${id} ORDER BY pk_video DESC LIMIT 1`), reader.rows(sql `SELECT themonth,thedata FROM urt_video_log WHERE videoId=${id} AND BINARY videoId=BINARY ${id} ORDER BY themonth DESC LIMIT 120`), reader.rows(sql `SELECT the_date,max_current,log_json FROM urt_video_live_log WHERE videoId=${id} AND BINARY videoId=BINARY ${id} ORDER BY the_date DESC,pk DESC LIMIT 366`),loadVideoComments(reader,id)]);
            const history = new Map<string, VideoData['history'][number]>();
            for (const log of logs)
                for (const [date, value] of Object.entries(object(log.thedata))) {
                    const o = object(value);
                    if (!history.has(date))
                        history.set(date, { date, views: integer(o.view), likes: integer(o.like), comments: integer(o.comment), measured: true });
                }
            const liveHistory = new Map<string, VideoData['liveHistory'][number]>();
            // The recorded daily peak can exceed every stored sample, as on the former analytics page.
            let livePeak: number | null = null;
            const peak = (value: number | null) => { if (value !== null && (livePeak === null || value > livePeak)) livePeak = value; };
            for (const log of liveLogs) {
                peak(storedCount(log.max_current));
                for (const [time, value] of Object.entries(object(log.log_json))) {
                    const viewers = storedCount(value), at = timestamp(`${text(log.the_date).slice(0, 10)} ${time.length === 5 ? time + ':00' : time}`);
                    // Every valid sample counts toward the peak, including ones the chart drops as same-time duplicates.
                    if (at) peak(viewers);
                    if (at && viewers !== null && !liveHistory.has(at))
                        liveHistory.set(at, { time: at, viewers, measured: true });
                }
            }
            const caption = durations[0]?.caption;
            return { video: video(r), commentSummary:summarizeVideoComments(comments[0]), durationSeconds: integer(durations[0]?.duration), captionAvailable: caption == null ? null : caption === 'true' || caption === '1', history: [...history.values()].sort((a, b) => a.date.localeCompare(b.date)), liveHistory: [...liveHistory.values()].sort((a, b) => a.time.localeCompare(b.time)), livePeak };
        },
        aiEvent: (id,event)=>eventReport(reader,aiDays,id,event),
        topicRelated: async (id,event,page=1)=>{
            const days=await aiDays({pk:String(id)});if(days.dailyId!==id||!days.date)throw new NotFound();
            const topic=days.rows.find(t=>t.title===event);if(!topic)throw new NotFound();
            const day=await relatedDay(days.rows,days.date),match=day.matches.get(topic.id),pageSize=30;
            const coverage=topicCoverage(topic,day.status==='ready'?match:undefined,day.tags,day.window);
            return {dailyId:id,date:days.date,title:topic.title,coverage,terms:match?.terms??{people:[],events:[]},page,pageSize,rows:(match?.primary??[]).slice((page-1)*pageSize,page*pageSize),possible:(match?.possible??[]).slice(0,pageSize),possibleTotal:match?.possible.length??0};
        },
        /** After an administrator ranking decision: the next home read recomputes keywords. */
        invalidateKeywordRanking(){cachedKeywordWindows.invalidate();cachedHome=homeResultCache();},
        home: () => {
          checkPublication();
          return cachedHome(async () => {
            const ready=trends?.publishedRanking();
            const windows=ready?async()=>{
                if(+clock()-Date.parse(ready.keywords.updatedAt!)>6*3600000)throw new DataSourceUnavailable();
                return ready;
            }:cachedKeywordWindows;
            const [channels, tags, live, days, exploration, totals, videoCount] = await Promise.all([channelsRows({ limit: '12' }), tagRows({ limit: '20' }).then(v => ({rows:v.rows,status:'available' as const})).catch(error => {if(error?.statusCode===422)return {rows:[],status:'bounded' as const};throw error;}), liveRows({ limit: '20' }), aiDays(), homeExploration(reader, clock(), diagnostic,rankingPools,windows,keywordSource), reader.rows(sql `SELECT (SELECT COUNT(*) FROM urt_channel WHERE flag_del IS NULL OR flag_del<1) AS channels,(SELECT COALESCE(SUM(view_week),0) FROM urt_count) AS weeklyViews,(SELECT COUNT(DISTINCT u_id) FROM urt_video_live WHERE actualEndTime IS NULL AND concurrentViewers>0 AND mtime>=${taipeiSql(new Date(clock().getTime() - 3600000))}) AS liveChannels,(SELECT COALESCE(SUM(concurrentViewers),0) FROM urt_video_live WHERE actualEndTime IS NULL AND concurrentViewers>0 AND mtime>=${taipeiSql(new Date(clock().getTime() - 3600000))}) AS liveViewers`,{operation:'home-summary'}), archiveTotal()]);
            const t = totals[0] ?? {};
            return { exploration, summary: { channels: integer(t.channels) ?? 0, videos: videoCount, weeklyViews: integer(t.weeklyViews) ?? 0, liveChannels: integer(t.liveChannels) ?? 0, liveViewers: integer(t.liveViewers) ?? 0 }, channels: channels.rows, tags: tags.rows, tagsStatus:tags.status, live: live.rows, events: await withTopicCoverage(relatedDay, days.rows, days.date), aiDate: days.date };
          });
        },
    };
    return api;
}
