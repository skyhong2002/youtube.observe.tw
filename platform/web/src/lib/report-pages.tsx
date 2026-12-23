import {defaultWindow} from "@/components/people/default-window";
import {EmptyVideoResults} from '@/components/EmptyVideoResults';
import Link from 'next/link';
import {shortDateTime} from '@/lib/format';
import {LiveHeading,ObservationAge} from '@/components/ObservationAge';
import {readKeywordMetadata} from './keyword-metadata-server';
import {ChannelProfile} from '@/components/ChannelProfile';
import {VideoSearchReadHint} from '@/components/VideoSearchReadHint';
import {KeywordProfile} from '@/components/KeywordProfile';
import {familyTabs,liveScopeLead} from '@/lib/report-navigation';
import {liveCoverageNotes} from '@/components/LiveCoverageNotice';
import { COMMENTS_PUBLISHED } from '@/lib/comments-launch';
import { TagFilters } from '@/components/TagFilters';
import { VideoAnalytics } from '@/components/VideoAnalytics';
import { VideoOverview } from '@/components/VideoOverview';
import { PromptPreview } from '@/components/PromptPreview';
import { LiveWall } from '@/components/LiveWall';
import { LiveStreamNavigation } from '@/components/LiveStreamNavigation';
import { UpcomingLive } from '@/components/UpcomingLive';
import { AiDailyBoard, aiDailyTitle, AI_DAILY_NETWORK_NOTES } from '@/components/AiDailyBoard';
import { AiHoursBoard } from '@/components/ai/AiHoursBoard';
import { AiPeriodsBoard } from '@/components/ai/AiPeriodsBoard';
import { AiAspectsBoard } from '@/components/ai/AiAspectsBoard';
import { AiEventPeopleBoard } from '@/components/ai/AiEventPeopleBoard';
import { AiDayPromptBoard } from '@/components/ai/AiDayPromptBoard';
import { AiEventWallBoard } from '@/components/ai/AiEventWallBoard';
import { AiEventBoard } from '@/components/ai/AiEventBoard';
import { notFound } from "next/navigation";
import {
    api,
    rejectMalformedPayload,
    type Search,
    type Collection,
    type ChannelRow,
    type ChannelData,
    type VideoRow,
    type VideoCollection,
    type VideoData,
    type LiveRow,
    type UpcomingLiveData,
    type AiDaysData,
    type TagRow,
    type KeywordRow,
    type HomeData,
} from "./api";
import { KeywordRankingView } from "@/components/KeywordRanking";
import { keywordTabs } from "@/components/VocabularyReport";
import { first, compact, count } from "./format";
import {reportFilterPath,type ReportRoute} from "./routes";
import {
    Heading,
    DataNotice,
    Unavailable,
    SectionHeading,
    Pagination,
    Tabs,
} from "@/components/ReportUI";
import {
    ChannelTable,
    VideoTable,
    LiveTable,
    TagCards,
} from "@/components/DataViews";
import { ReportFilters } from "@/components/Filters";
import { PeopleBoard } from '@/components/people/PeopleBoard';
import { rankingPictures } from '@/components/people/people-pictures';
import { ChannelInsightsBoard } from '@/components/people/ChannelInsightsBoard';
import { ChannelComparisonBoard } from '@/components/people/ChannelComparisonBoard';
import type { ChannelInsights } from '../../../shared/people';
import { ExpandedReport, categoryLabel } from "@/components/ExpandedReport";
import { VocabularyReport } from "@/components/VocabularyReport";
import { RefreshControl } from "@/components/RefreshControl";
import { ScrollMore } from "@/components/ScrollMore";
import { ReportMethod } from "@/components/ReportMethod";
import { ChannelContext } from "@/components/ChannelContext";
import { queryString } from "@/lib/query-string";
// The live API serves at most 200 rows per page (reports/query.ts).
const LIVE_SCROLL_STEP = 50, LIVE_SCROLL_MAX = 200;
function Failure({ status, title, path, search }: { status: number; title: string; path?: string; search?: Search }) {
    if (status === 404) notFound();
    return <Unavailable path={path} search={search} status={status} title={title} />;
}
export async function ReportPage(props: {
    route: ReportRoute;
    search: Search;
    path: string;
}) {
    // A channel's sub-reports carry generic titles (「頻道影片」), so name the channel above them.
    const channelId = props.path.match(/^\/channels\/(\d+)\/.+$/)?.[1];
    return channelId ? <><ChannelContext id={channelId} /><ReportBody {...props} /></> : <ReportBody {...props} />;
}
async function ReportBody({
    route,
    search,
    path,
}: {
    route: ReportRoute;
    search: Search;
    path: string;
}) {
    search = { ...search, ...route.query };
    if (route.kind === 'people')
        return <PeopleBoard apiPath={route.apiPath} path={path} search={search} title={route.title} family={route.family}/>;
    // Retain old exact citations and daily aliases. Only the bare AI overview switches to the rolling report.
    const channelOverview = path.match(/^\/channels\/(\d+)\/ai$/);
    if (route.kind === 'channel-insights' || (channelOverview && !['pk','date','days','type','history'].some(key => search[key] !== undefined))) {
        const insightsPath=channelOverview ? `channels/${channelOverview[1]}/insights` : route.apiPath;
        const result = await api<ChannelInsights>(insightsPath, search);
        if (!result.ok && result.status === 422) return <>
            <Heading title={route.title} method={false}/>
            <p>這段期間的資料量過大，請縮短觀測期間。</p>
            <Link className="inline-block py-3 underline" prefetch={false} href={path+"?days=1"}>查看最近一天 →</Link>
        </>;
        if (!result.ok) return <Failure path={path} search={search} status={result.status} title={route.title}/>;
        const {data} = result.response;
        if (!data?.coverage || !data.tones || ![data.timeline,data.ranking,data.trend,data.angles,data.camps,data.categories].every(Array.isArray)) {
            rejectMalformedPayload();
            return <Failure path={path} search={search} status={502} title={route.title}/>;
        }
        const view=await defaultWindow(api,insightsPath,search,result.response);
        return <ChannelInsightsBoard pictures={view.data.ranking.length ? await rankingPictures() : undefined} {...view}/>;
    }
    // Old dated overview links select the same daily data. Reuse its card
    // presentation, tabs and pagination without issuing a second API request.
    if (channelOverview && ['date','days','type'].some(key => search[key] !== undefined))
        return <ExpandedReport apiPath={route.apiPath} path={path+'/days'} search={search} title={route.title} family={route.family}/>;
    if (path === '/ai/aspects' && !['history','condition','tagid','or','not','offset','limit'].some(key => search[key] !== undefined))
        return <ChannelComparisonBoard search={search}/>;
    // Keep the dedicated analytics report available even while comment collection is offline.
    // The report's historical statistics and live observations are independent of comments.
    if (route.kind === "video-analytics") {
        return <VideoAnalytics apiPath={route.apiPath} search={search} path={path} />;
    }
    if (route.kind === "prompt-preview") return path.startsWith("/ai/days")?<AiDayPromptBoard apiPath={route.apiPath} search={search} path={path} />:<PromptPreview apiPath={route.apiPath} search={search} path={path} />;
    if (route.kind === "live-wall") return /^\/ai\/events\/\d+\/wall$/.test(path)?<AiEventWallBoard apiPath={route.apiPath} search={search} path={path} />:<LiveWall apiPath={route.apiPath} search={search} path={path} />;
    if (route.kind === "vocabulary")
        return <VocabularyReport search={search} path={path} />;
    if (route.kind === "keyword-ranking") {
        // Same public `home` read as the homepage, so both share one revalidated cache entry.
        const result = await api<HomeData>("home");
        if (!result.ok)
            return <Failure path={path} search={search} status={result.status} title={route.title} />;
        const { data, meta } = result.response;
        return <KeywordRankingView exploration={data.exploration ?? {}} meta={meta}
            initial={first(search.window) === "today" ? "today" : "week"}
            notice={<DataNotice meta={meta} />}
            tabs={<Tabs active={path} items={keywordTabs} />} />;
    }
    if (["channels", "tag-channels"].includes(route.kind)) {
        const [result, category] = await Promise.all([
            api<import("@/lib/api").ChannelCollection>(route.apiPath, search),
            categoryLabel(route.kind === "tag-channels" ? route.id : undefined),
        ]);
        if (!result.ok)
            return <Failure path={path} search={search} status={result.status} title={route.title} />;
        const { data, meta } = result.response;
        return (
            <>
                <Heading
                    title={category ? `${category} · 分類頻道` : route.title}
                    meta={meta}
                />
                <DataNotice meta={meta} />
                <Tabs items={familyTabs(path,search,meta.coverage)} active={path} />
                <ReportFilters mode="channels" search={search} path={path} channelRanking={data.ranking} collection={data} />
                {(data.rows.length > 0 || data.offset === 0) && <ChannelTable rows={data.rows} offset={data.offset} ranking={data.ranking} responsive/>}
                <Pagination collection={data} search={search} path={path} />
                <ReportMethod path={path} description={route.description} meta={meta} notes={data.ranking.min!==null?[`目前門檻：${data.ranking.minMetric==='views'?'累計觀看':'訂閱人數'}至少 ${count(data.ranking.min)}。`]:[]}/>
            </>
        );
    }
    if (
        ["videos", "channel-videos", "tag-videos", "keyword-videos"].includes(
            route.kind,
        )
    ) {
        const categoryId=route.kind==='tag-videos'?route.id:undefined;
        const [result,metadata,category] = await Promise.all([
            api<VideoCollection>(route.apiPath, search),
            route.kind==='keyword-videos'&&route.id?readKeywordMetadata(route.id):Promise.resolve(undefined),
            categoryLabel(categoryId),
        ]);
        if (!result.ok)
            return <><Failure path={path} search={search} status={result.status} title={route.title} />{result.status===503&&first(search.q)?.trim()&&<><VideoSearchReadHint/><ReportFilters mode="videos" search={search} path={path}/></>}</>;
        const { data, meta } = result.response;
        if(route.kind==='keyword-videos'&&route.id)return <KeywordProfile metadata={metadata} keyword={route.id} description={route.description} data={data} meta={meta}
            period={{from:first(search.from)??null,to:first(search.to)??null,days:first(search.days)??null,since:first(search.since)??null,until:first(search.until)??null}}
            notice={<DataNotice meta={meta}/>}
            tabs={<Tabs items={familyTabs(path,search,meta.coverage)} active={path}/>}
            filters={<ReportFilters collection={data} mode="videos" search={search} path={path}/>}
            pagination={<Pagination collection={data} search={search} path={path}/>}/>;
        return (
            <>
                <Heading
                    title={category ? `${category} · 分類影片` : route.title}
                    meta={meta}
                />
                <DataNotice meta={meta} />
                <Tabs items={familyTabs(path,search,meta.coverage)} active={path} />
                <ReportFilters mode="videos" search={search} path={path} collection={data} />
                {data.rows.length > 0 ? <VideoTable rows={data.rows} query={first(search.q)} sort={{path,search}} responsive/>
                    : data.offset === 0 && <EmptyVideoResults path={path} search={search} apiPath={route.apiPath}/>}
                <Pagination collection={data} search={search} path={path} />
                <ReportMethod path={path} description={route.description} meta={meta}/>
            </>
        );
    }
    if (route.kind === "live-upcoming") {
        const result = await api<UpcomingLiveData>(route.apiPath);
        return result.ok
            ? <UpcomingLive data={result.response.data} meta={result.response.meta} />
            : <><LiveStreamNavigation current="upcoming" /><Failure path={path} search={search} status={result.status} title={route.title} /></>;
    }
    if (route.kind === "live") {
        const result = await api<Collection<LiveRow>>(route.apiPath, search);
        if (!result.ok)
            return <><LiveStreamNavigation current="current" /><Failure path={path} search={search} status={result.status} title={route.title} /></>;
        const { data, meta } = result.response;
        // The live list grows by scrolling up to the API's page cap; offset pages remain for longer lists and old links.
        const liveScrollNext = data.offset === 0 && data.total !== null && data.rows.length < data.total && data.limit < LIVE_SCROLL_MAX
            ? `${path}${queryString({ ...search, limit: String(Math.min(data.limit + LIVE_SCROLL_STEP, LIVE_SCROLL_MAX)) })}`.replace(/%2C/gi, ",")
            : undefined;
        // Sorting reorders the listed rows in the browser, so it first loads every row the page cap allows.
        const liveComplete = liveScrollNext && `${path}${queryString({ ...search, limit: String(Math.min(data.total!, LIVE_SCROLL_MAX)) })}`.replace(/%2C/gi, ",");
        return (
            <>
                <Heading
                    title={data.rows.length ? <LiveHeading stamp={meta.updatedAt} requestedAt={meta.requestedAt} title={route.title}/> : route.title}
                    lead={liveScopeLead(search)}
                    meta={meta}
                />
                <DataNotice meta={meta} />
                {data.rows.length > 0 && <ObservationAge stamp={meta.updatedAt} requestedAt={meta.requestedAt} />}
                <Tabs items={familyTabs(path,search,meta.coverage)} active={path} />
                <ReportFilters mode="live" search={search} path={path} liveAsOf={shortDateTime(meta.requestedAt)} />
                {/* One quiet line instead of metric cards: the count, the listed viewers and the refresh control. */}
                <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
                    <p className="m-0 text-sm text-zinc-600 dark:text-zinc-400">
                        <strong className="text-base font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">{count(data.total)}</strong> 場直播觀測
                        <span aria-hidden="true" className="mx-2 text-zinc-300 dark:text-zinc-700">·</span>
                        所列直播最後觀測合計 <strong className="text-base font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">{compact(data.rows.reduce((sum, row) => sum + row.currentViewers, 0))}</strong> 人
                        <span className="ml-1 text-xs text-zinc-500 dark:text-zinc-400">（同一觀眾可能重複計入）</span>
                    </p>
                    <RefreshControl />
                </div>
                {(data.rows.length>0 || !data.offset) && <LiveTable rows={data.rows} offset={data.offset} complete={liveComplete || undefined} />}
                <ScrollMore next={liveScrollNext} shown={data.rows.length} total={data.offset === 0 ? data.total : null} unit="場直播" />
                {(data.offset > 0 || data.limit >= LIVE_SCROLL_MAX) && <Pagination collection={data} search={search} path={path} />}
                <ReportMethod path={path} description={route.description} meta={meta} notes={liveCoverageNotes(meta.coverage)}/>
            </>
        );
    }
    if (route.kind === "ai-days") {
        search = {
            ...search,
            ...(route.id ? { date: route.id } : {}),
            ...(route.condition ? { condition: route.condition } : {}),
        };
        const result = await api<AiDaysData>(route.apiPath, search);
        if (!result.ok)
            return <Failure path={path} search={search} status={result.status} title={route.title} />;
        const { data, meta } = result.response;
        return (
            <>
                <Heading
                    title={aiDailyTitle(data.date,data.condition)}
                    lead={`${count(data.rows.length)} 個議題 · 彙整名單共 ${count(data.channels)} 個頻道`}
                    meta={meta}
                />
                <DataNotice meta={meta} />
                <Tabs items={familyTabs(path,search,meta.coverage)} active={path} />
                <AiDailyBoard data={data} dated={Boolean(route.id || search.date || search.pk)} type={typeof search.type==="string" && !search.pk ? search.type : undefined} />
                <ReportMethod path={path} description={route.description} meta={meta} notes={AI_DAILY_NETWORK_NOTES}/>
            </>
        );
    }
    if (route.kind === "ai-event") {
        return <AiEventBoard apiPath={route.apiPath} title={route.title} description={route.description} path={path} search={search} />;
    }
    if (route.kind === "channel") {
        const result = await api<ChannelData>(route.apiPath, search);
        if (!result.ok)
            return <Failure path={path} search={search} status={result.status} title={route.title} />;
        const { data, meta } = result.response;
        return <ChannelProfile data={data} meta={meta} path={path} search={search}/>;
    }
    if (route.kind === "video") {
        const result = await api<VideoData>(
            `videos/${encodeURIComponent(route.id!)}`,
            search,
        );
        if (!result.ok)
            return <Failure path={path} search={search} status={result.status} title={route.title} />;
        return <VideoOverview data={result.response.data} meta={result.response.meta} path={path} description={route.description} />;
    }
    if (route.kind === "tags") {
        const result = await api<Collection<TagRow>>(route.apiPath, search);
        if (!result.ok)
            return <Failure path={path} search={search} status={result.status} title={route.title} />;
        const { data, meta } = result.response;
        return (
            <>
                <Heading
                    title={route.title}
                    meta={meta}
                />
                <DataNotice meta={meta} />
                <TagFilters search={search} path={path} />
                <TagCards rows={data.rows} />
                <Pagination collection={data} search={search} path={path} />
                <ReportMethod path={path} description={route.description} meta={meta}/>
            </>
        );
    }

    // /ai pages restored to their Laravel content and layout (see components/ai).
    const AiBoard = path === "/ai/hours" ? AiHoursBoard : path === "/ai/periods" ? AiPeriodsBoard : path === "/ai/aspects" ? AiAspectsBoard : /^\/ai\/events\/\d+\/people$/.test(path) ? AiEventPeopleBoard : null;
    if (AiBoard) return <AiBoard apiPath={route.apiPath} path={path} search={search} title={route.title} family={route.family} filterPath={reportFilterPath(path,route)} />;
    return (
        <ExpandedReport
            apiPath={route.apiPath}
            path={path}
            search={search}
            title={route.title}
            family={route.family}
            filterPath={reportFilterPath(path,route)}
        />
    );
}
function AnalysisContent({ value }: { value: unknown }) {
    if (typeof value === "string")
        return <p style={{ whiteSpace: "pre-wrap" }}>{value}</p>;
    if (Array.isArray(value))
        return (
            <div>
                {value.map((item, index) => (
                    <AnalysisContent key={index} value={item} />
                ))}
            </div>
        );
    if (value && typeof value === "object")
        return (
            <dl>
                {Object.entries(value).map(([key, item]) => (
                    <div key={key}>
                        <dt style={{ fontSize: 12, fontWeight: 700 }}>{key}</dt>
                        <dd style={{ margin: 0 }}>
                            <AnalysisContent value={item} />
                        </dd>
                    </div>
                ))}
            </dl>
        );
    return value === null || value === undefined ? null : (
        <p>{String(value)}</p>
    );
}
