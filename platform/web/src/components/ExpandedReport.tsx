import {dayReport, dateAxis, otherCity} from "@/lib/report-recovery";
import {TrendControls} from './TrendControls';
import {windowTitle} from '../../../shared/trend-settings';
import {TrendRequest} from './TrendRequest';
import {withObservationLinks} from "@/lib/observation-links";
import {ChannelEventBoard} from './ai/ChannelEventBoard';
import {ChannelDailyList, channelDailyList} from './ai/ChannelDailyList';
import {ComparisonControls} from './ComparisonControls';
import {groupDefinitions} from '../../../api/src/reports/group-definitions';
import {DailyTrendControls, ReportSwitches} from './DailyTrendControls';
import {ExpandedFilters,filterDates} from './ExpandedFilters';
import {filterOptionsMatch, type FilterOptions} from '../../../shared/filter-options';
import {familyTabs} from '@/lib/report-navigation';
import {ObservationValue} from './ObservationValue';
import {ReportTable} from './ReportTable';
import {CandidateDates, candidateReport, emptyGroupRanking, liveTrend, reportGap, Elsewhere, emptyElsewhere, mayorElsewhere } from './ReportGaps';
import {ReportWordCloud} from './ReportWordCloud';
import {reportStyle as ui} from '@/lib/report-styles';
import {LiveDayControls, liveCalendar} from './LiveDayControls';
import {liveCoverageNotes} from './LiveCoverageNotice';
import {ReportMethod} from './ReportMethod';
import Link from "next/link";
import { notFound } from "next/navigation";
import { api, rejectMalformedPayload, type Search, type VideoData, type ReportMeta } from "@/lib/api";
import { count, first, share, taipeiCalendarDate } from "@/lib/format";
import { CloudEmpty, cloudWindow, emptyCloud, LiveEmpty } from "./EmptyRecovery";
import {
    type ReportData,
    safeReportHref,
} from "@/lib/report-contract";
import {
    Heading,
    DataNotice,
    Unavailable,
    Empty,
    Metric,
    Pagination,
    SectionHeading,
    Tabs,
} from "./ReportUI";
import { ChannelViewValues, ChartValues, TimeChart } from "./Charts";
import { SeriesCompareChart } from "./SeriesCompareChart";
import { compareOnOneAxis, reportComparisons } from "@/lib/series-compare";
import { Suspense, type ReactNode } from "react";
import { MayorShare, MayorShareLive, MayorSwitcher, MayorSwitcherLive } from "./MayorShare";
import { searchView } from "@/lib/mayor-view";
import { cities } from "../../../shared/city-definitions";
import { queryString } from "@/lib/query-string";
// Sections with this many columns or fewer are term/value lists: bounded width and a row preview.
const NARROW_SECTION_COLUMNS = 3, SECTION_PREVIEW_ROWS = 30;
// Rows past the preview (n+31 = SECTION_PREVIEW_ROWS + 1) are hidden until the toggle after the table opens; important beats the
// phone stacking rule (.table-stack tr), which is unlayered CSS.
const sectionPreview = "[&:not(:has(details[open]))_tbody>tr:nth-child(n+31)]:hidden!";
// Coverage bookkeeping (cache days per group and date, source coverage) backs the figures above;
// it opens on request instead of filling the page between the charts and the data.
// The channel AI report's provenance tables (source records, cited videos) are audit detail:
// they follow the AI summaries, folded, instead of standing between the reader and them.
const provenanceSection = (section: { key?: string }) => section.key === "sources" || section.key === "references";
const coverageSection = (section: { key?: string; title: string }) => section.key === "window-coverage" || section.key === "daily-source-totals" || /涵蓋|覆蓋/.test(section.title);

/** Use the same bounded, public taxonomy lookup on every category subpage. */
export async function categoryLabel(id?: string) {
    if (!id) return;
    const key = String(Number(id));
    const result = await api<FilterOptions>("filter-options/tags", {ids:key}, {optional:true});
    const name = result.ok && filterOptionsMatch(result.response.data, {kind:"tags", ids:[key], limit:20})
        ? result.response.data.rows[0]?.label : undefined;
    return name ? `${name}（#${id}）` : `分類 #${id}（名稱無法取得）`;
}

type DateRange = {from:string; to:string};
type DatedReport = ReportData & {
    period?: DateRange;
    sourceAvailability?: {date:string; status:string}[];
};
function calendarDay(value:unknown): value is string {
    if (typeof value!=="string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const time=Date.parse(value);
    return Number.isFinite(time) && new Date(time).toISOString().slice(0,10)===value;
}

// Group boundaries and the last usable value are different facts. A rolling
// point can include earlier days, and a ranking has no daily series at all.
function reportDates(path:string, data:DatedReport, meta:ReportMeta) {
    const people=/^\/channels\/\d+\/people$/.test(path);
    const group=/^\/groups\/[^/]+\/(trends|ranking)$/.test(path);
    if (!people && !group) return;
    const {coverage}=meta;
    const matrix=people ? data.sections?.find(section=>section.key==="people-matrix")?.rows
        .map(row=>row.date).filter(calendarDay).sort() : undefined;
    const from=coverage.from ?? data.period?.from ?? matrix?.[0];
    const to=coverage.to ?? data.period?.to ?? matrix?.at(-1);
    if (!calendarDay(from) || !calendarDay(to) || from>to) return;
    const exclusive=group && coverage.startBoundary==="exclusive" && from<to;
    const start=exclusive ? new Date(Date.parse(from)+86400000).toISOString().slice(0,10) : from;
    const days=(Date.parse(to)-Date.parse(start))/86400000+1;
    let cutoff:string;
    if (people) {
        const last=data.sourceAvailability?.filter(day=>day.status==="observed" || day.status==="partial")
            .map(day=>day.date).filter(calendarDay).sort().at(-1);
        cutoff=last ? "可用分析截至 "+last : coverage.observedDays===0 ? "期間內無可用分析" : "分析截止日未提供";
    } else if (path.endsWith("/trends")) {
        const points=data.series?.flatMap(series=>series.points);
        const last=points?.filter(point=>Number.isFinite(point.value)).map(point=>point.time).filter(calendarDay).sort().at(-1);
        cutoff=last ? "有值的"+(data.trend?windowTitle(data.trend):"七日")+"趨勢截至 "+last : points?.length ? "期間內無有效趨勢值" : "趨勢截止日未提供";
    } else {
        // Only a full count proves that the end date also has a value.
        const throughEnd=data.rows.some(row=>row.viewsKnownDays===days || row.videosKnownDays===days);
        const empty = emptyGroupRanking(data);
        cutoff=throughEnd ? "排行資料截至 "+to : empty ? "期間內無有效排行數值" : "未提供最後有值日期";
    }
    return <span className="leading-relaxed tabular-nums">
        <span className="block font-medium text-zinc-800 dark:text-zinc-200">
            {people?"分析期間":path.endsWith("/trends")?"趨勢日期":"排行期間"} {start} 至 {to} · 共 {days} 日
        </span>
        {!meta.updatedAt && meta.timezone==="Asia/Taipei" && "台北時間 · "}{cutoff}
    </span>;
}

function categoryRange(data: ReportData & {periods?:{short?:DateRange;long?:DateRange}}, coverage:ReportMeta["coverage"]) {
    // The matrix has the complete date axis, including missing days and pages beyond the first.
    const dates = data.sections?.find(s=>s.key==="daily-metrics")?.rows.map(r=>r.date);
    if (dates?.length) return `${dates[0]} 至 ${dates.at(-1)} · 共 ${dates.length} 天`;
    if (coverage.from && coverage.to) return coverage.from === coverage.to ?
        `觀測日期 ${coverage.from}` : `${coverage.from} 至 ${coverage.to}`;
    if (coverage.days && coverage.longDays) {
        const span = (range?:DateRange) => range?.from && range.to ? `（${range.from} 至 ${range.to}）` : "";
        return `短期 ${coverage.days} 天${span(data.periods?.short)} · 長期 ${coverage.longDays} 天${span(data.periods?.long)}`;
    }
}

// Use raw, paginated API values only. Matrix details are rounded for display,
// and the top 31 terms on each day cannot reconstruct a term's period total.
function rankingExamples(data:ReportData, coverage:ReportMeta["coverage"]) {
    const days = dateAxis(data);
    const diff = coverage.appliedDiff;
    if (!days?.length || typeof diff!=="boolean" || (!diff && coverage.comparableLineage!==true)) return;
    const valid = days.filter(day=>day.status==="available").length;
    if (!valid || valid===days.length) return;
    const available = new Set(days.filter(day=>day.status==="available").map(day=>day.date));
    const examples = data.rows.flatMap(({date, term, dailyValue, periodTotal, value:score}) => {
        if (!calendarDay(date) || !available.has(date) || typeof term!=="string" || !term.trim() ||
            typeof dailyValue!=="number" || typeof periodTotal!=="number" || typeof score!=="number" ||
            ![dailyValue,periodTotal,score].every(Number.isFinite)) return [];
        const value = dailyValue-periodTotal/days.length;
        if (score!==(diff?value:dailyValue)) return [];
        const alternate = dailyValue-periodTotal/valid;
        const reversed = value*alternate<0 && Math.abs(value)>=0.0005 && Math.abs(alternate)>=0.0005;
        return [{date,term,dailyValue,periodTotal,value,alternate,reversed}];
    });
    const reversals = new Map<string,string>();
    for (const row of examples) {
        if (diff) reversals.set(row.date+row.term,`若只除以有資料的 ${valid} 天，差值約為 ${signed(row.alternate)}${row.reversed?'，正負反轉':''}`);
    }
    return {example:examples.find(example=>example.reversed) ?? examples[0],reversals};
}

function signed(value:number) {
    const text=count(value);
    return text==="-0" ? "0" : value>0 && text!=="0" ? "+"+text : text;
}

function DailyRankingNote({data,coverage,path,search,example}: {
    example?:NonNullable<ReturnType<typeof rankingExamples>>["example"];
    data:ReportData; coverage:ReportMeta["coverage"]; path:string; search:Search;
}) {
    // The full date axis includes withheld and unparseable dates, even on a paginated report.
    const days = dateAxis(data);
    if (!days?.length || typeof coverage.appliedDiff !== "boolean") return null;
    const valid = days.filter(day => day.status === "available").length;
    const missing = days.length - valid;
    const comparable = coverage.appliedDiff || coverage.comparableLineage===true;
    const exact = example && [example.dailyValue,example.periodTotal,example.value].every(n=>Number(n.toFixed(3))===n);
    const sparse = comparable && missing>0 && valid>0;
    const switchMode = valid>0 && (coverage.appliedDiff || (comparable && !coverage.requestedDiff));
    if (!data.sections?.some(s=>s.key==="rank-matrix" && s.rows.length))
        return <p className="text-sm tabular-nums">有效資料 {valid} / {days.length} 天</p>;
    return <div className="mb-1 border-l-2 border-brand-600 pl-3 text-sm leading-relaxed tabular-nums text-zinc-600 dark:text-zinc-300">
        <div className="flex items-center justify-between gap-x-3">
            <p className="font-semibold text-zinc-900 dark:text-zinc-100">{!valid ? "這段期間沒有可用的詞彙資料。"
                : coverage.appliedDiff ? "先看當日原值，名次仍按差值排列。"
                : coverage.requestedDiff ? "無法跨日比較，僅顯示當日原值。"
                : "按當日原值排名。"}</p>
            {switchMode && <Link className={ui.button+" shrink-0 max-sm:px-2"} prefetch={false}
                href={path+queryString({...search,diff:coverage.appliedDiff?"0":"1"})}>
                {coverage.appliedDiff?"改按當日原值排名":"改按差值排名"}
            </Link>}
        </div>
        <p>有效資料 {valid} / {days.length} 天{missing > 0 &&
            `，缺少的 ${missing} 天${coverage.appliedDiff ? "仍計入分母，" : ""}不代表零。`}</p>
        {sparse && coverage.appliedDiff && <p className="text-amber-900 dark:text-amber-300">
            平均時等同把缺日計為 0，差值正負可能相反。
        </p>}
        {(sparse || coverage.appliedDiff) && <details>
            <summary className="w-fit cursor-pointer py-1 font-medium text-zinc-800 dark:text-zinc-200">差值算法{example?"與試算":""}</summary>
            {sparse && !coverage.appliedDiff && <p>若改按差值，差值分母含全部 {days.length} 天，平均時等同把缺日計為 0，正負可能相反。</p>}
            <p>差值 = 當日原值 −（該詞期間合計 ÷ {days.length} 天）</p>
            {example && <p className="mt-1 [overflow-wrap:anywhere]">
                {example.date}「{example.term}」
                <strong className="font-semibold text-zinc-900 dark:text-zinc-100">
                    {count(example.dailyValue)} −（{count(example.periodTotal)} ÷ {days.length}）{exact?"＝":"≈"} {signed(example.value)}
                </strong>
            </p>}
            {example?.reversed && <p className="text-amber-900 dark:text-amber-300">
                若只除以有資料的 {valid} 天，差值約為 {signed(example.alternate)}，正負反轉。
            </p>}
        </details>}
    </div>;
}

// A reviewed group is a usable display alias only when its entire condition
// is one tag. Never infer a category from a multi-tag group or a conflicting alias.
const aliases = new Map<string, string | null>();
for (const {groups} of Object.values(groupDefinitions)) {
    for (const {name, filters} of groups) {
        const id = filters.tagid;
        if (Object.keys(filters).length !== 1 || !/^\d+$/.test(id)) continue;
        aliases.set(id, aliases.has(id) && aliases.get(id) !== name ? null : name);
    }
}

function identifyMissingTags(data: ReportData, path:string) {
    let missing = false, usedAlias = false;
    const label = (id:string, chart=false) => {
        if (!/^\d+$/.test(id)) return id;
        missing = true;
        const alias = aliases.get(id);
        if (!alias) return `分類 #${id}（名稱無法取得）`;
        usedAlias = true;
        return chart ? alias : `${alias}（#${id}）`;
    };
    if (/^\/groups\/[^/]+$/.test(path)) {
        data = {...data, rows:data.rows.map(row => typeof row.filter === "string"
            ? {...row,filter:row.filter.replace(/分類 #(\d+)/g,(_,id)=>label(id))} : row)};
    } else if (path === "/live/trends/daily") {
        const rows = (items:ReportData["rows"]) => items.map(row=>{
            const tag = row.tag;
            if (typeof tag === "string") return {...row,tag:label(tag)};
            return tag && typeof tag === "object" && typeof tag.value === "string"
                ? {...row,tag:{...tag,value:label(tag.value)}} : row;
        });
        data = {...data,rows:rows(data.rows),sections:data.sections?.map(s=>({...s,rows:rows(s.rows)})),
            series:data.series?.map(s=>({...s,name:label(s.name,true)}))};
    }
    return {data, missing, usedAlias};
}

/** A day's source status explains its empty cells, so it follows the date instead of ending outside a phone's screen. */
function sourceBesideDate(data:ReportData): ReportData {
    return !data.sections?.some(s=>s.columns[0]?.key==="date" && s.columns.at(-1)?.key==="source") ? data : {...data,
        sections:data.sections.map(s=>s.columns[0]?.key==="date" && s.columns.at(-1)?.key==="source"
            ? {...s,columns:[s.columns[0],s.columns.at(-1)!,...s.columns.slice(1,-1)]} : s)};
}

function TrendDates({data,coverage,live}:{data:ReportData;coverage:ReportMeta["coverage"];live:boolean}) {
    const points=data.series?.[0]?.points;
    const {from,to}=coverage;
    if (!points?.length || typeof from!=="string" || typeof to!=="string") return null;
    const last=points.at(-1)!.time;
    // The condition row above already gives the dates queried; only what the chart does differently is said here.
    return <p className="my-3 text-sm leading-relaxed tabular-nums text-zinc-600 dark:text-zinc-400">
        {live ? last<to ? `圖表到 ${last}，未納入結束日 ${to}。摘要含結束日。` : "摘要與圖表都含結束日。"
            : `共 ${points.length} 個時點，${data.trend?windowTitle(data.trend):"每點涵蓋當日與前 6 天"}。`}缺值保留時點。
    </p>;
}

function sectionEmpty(path:string, key:string|undefined, coverage:ReportMeta["coverage"], description:string) {
    if (/\/cloud$/.test(path) && (key==="short" || key==="long")) {
        return {title:`尚無可顯示的${cloudWindow(key,coverage)}詞彙權重`,
            description:"這段期間沒有可用的原始權重，無法據此比較詞彙熱度。"};
    }
    if (/^\/ai\/(events\/\d+|days\/\d+\/events)\/history$/.test(path)) {
        return {title:"尚無經編輯審核的事件關聯",description:"跨日來源脈絡依 AI 分析的對應整理，只有經編輯確認的關聯才會列在這裡。"};
    }
    return {title:"這個項目尚無觀測資料",description};
}

async function liveVideoTitle(id:string, title:string) {
    if (title && title !== id) return title;
    const result = await api<VideoData>(`videos/${id}`, {}, {optional:true});
    const video = result.ok ? result.response.data.video : undefined;
    return video?.id === id && video.title && video.title !== id ? video.title : undefined;
}

// liveDayMetrics groups samples by video and hour. hourlyPeak then selects
// one hour per day, before applying the requested rolling calculation.
const liveMetrics = {
    tags_views:"七日在線峰值加總",
    tags_video:"七日直播影片數峰值加總",
};
function liveComparison(data:ReportData): ReportData {
    const videos = data.filters?.find(f=>f.key==="type")?.value === "tags_video";
    const metric=(key:keyof typeof liveMetrics)=>data.trend
        ? (key==='tags_video'?'直播影片數峰值':'在線峰值')+' · '+windowTitle(data.trend) : liveMetrics[key];
    return {...data,
        filters:data.filters?.map(f=>f.key!=="type" ? f : {...f,options:f.options?.map(o=>
            o.value==="tags_views" || o.value==="tags_video" ? {...o,label:metric(o.value)} : o)}),
        columns:data.columns.map(c=>c.key==="value" ? {...c,label:metric(videos?'tags_video':'tags_views'),unit:videos?"部":"人次"}
            : c.key==="observedDays" ? {...c,label:`近 ${data.trend?.window??7} 天有資料日數`} : c),
    };
}
function LiveComparisonGuide({data}:{data:ReportData}) {
    const points = data.series?.[0]?.points;
    if (!points?.length) return null;
    const videos = data.filters?.find(f=>f.key==="type")?.value === "tags_video";
    return <div className={ui.note}>
        <p className="font-medium text-zinc-900 dark:text-zinc-100">{points[0].time} 至 {points.at(-1)?.time} · 每天 1 點，共 {points.length} 個時點</p>
        <details>
            <summary className="cursor-pointer py-1">{data.trend?windowTitle(data.trend):"每點回看 7 天，加總每日峰值"} · 計算與缺值說明</summary>
            <p>{videos?"每小時計算標題含該詞的直播影片數":"每小時先取標題含該詞的各場直播在線人數峰值，再加總"}，每天只取最高的一小時。{data.trend?"":"每個點加總當日與前 6 天的每日峰值。"}{videos?"同一影片跨日可重複計入。":"同一觀眾可重複計入，無法換算為同時在線人數或累計觀看。"}</p>
            <p>只計有資料的日期。當天資料完整但沒有該詞時記為 0，整個時段沒有可用值則顯示「—」。</p>
        </details>
    </div>;
}

type Series = NonNullable<ReportData["series"]>[number];
const observed = (series:Series) => series.points.some(point=>Number.isFinite(point.value));

// Some charts show only the first 12 terms or just one of several metrics.
// Check the actual page too. Zero covered days is metadata, not a measurement.
function emptyObservations(data:ReportData) {
    const metrics = data.columns.filter(c=>!["date","hour","group","term","tag"].includes(c.key));
    const coverage = (key:string)=>["observedDays","viewsKnownDays","videosKnownDays"].includes(key) || key.endsWith("：日數");
    return metrics.some(c=>!coverage(c.key)) && data.rows.every(row=>metrics.every(({key})=>{
        const cell=row[key];
        const value=cell!==null && typeof cell==="object" ? cell.value : cell;
        return value==null || (coverage(key) && value===0);
    }));
}

function ObservationRows({data,fold,title,children}:{data:ReportData;fold:boolean;title:string;children:ReactNode}) {
    if (!fold) return <><SectionHeading title={title}/>{children}</>;
    const days=data.columns.filter(c=>c.key==="observedDays" || c.key.endsWith("：日數"));
    // Daily live summaries count days across the entire query, not per point.
    const noDays=data.columns.some(c=>c.key==="date") && days.length>0 && data.rows.every(row=>days.every(c=>row[c.key]===0));
    return <details className="mt-6 min-w-0">
        <summary className="cursor-pointer py-2 text-base font-semibold">
            觀測明細
            <span className="ml-2 text-sm font-normal text-zinc-600 dark:text-zinc-400">
                {data.total>data.rows.length?"本頁 ":""}{count(data.rows.length)} 筆
            </span>
            {noDays && <span className="block text-sm font-normal text-zinc-600 dark:text-zinc-400">每點回看 {data.trend?.window??7} 天，其中有資料 0 天</span>}
        </summary>
        {children}
    </details>;
}

function MissingCharts({series, hourly, mixed}:{series:Series[]; hourly:boolean; mixed:boolean}) {
    const names=series.map(item=>item.name);
    // The hourly page draws one series per date, so its missing series are days rather than groups.
    const unit=names.every(calendarDay)?"天":"組";
    return <details className={ui.panel+" group/missing mt-4 text-sm leading-relaxed"}>
        <summary className="cursor-pointer [overflow-wrap:anywhere]">
            <span className="font-semibold">{mixed?"另有":"所列"} {series.length} {unit}{unit==="天"?"沒有任何":"在整段期間均無"}有效觀測</span>
            <span className="mt-1 block text-zinc-600 dark:text-zinc-300">{filterDates(names.slice(0,8).join("、"))}{names.length>8?" 等":""}</span>
            <span className={ui.link+" group-open/missing:hidden"}>展開查看各{unit}{unit==="天"?"的":"與"}{hourly?"逐時":"逐日"}數值</span>
            <span className={ui.link+" hidden group-open/missing:inline"}>收合數值明細</span>
        </summary>
        <div className="mt-2 divide-y divide-zinc-200 border-t border-zinc-200 dark:divide-zinc-700 dark:border-zinc-700">
            {series.map((item,index)=>item.points.length
                ? <ChartValues key={index} {...item} label={item.name} summary={item.name} observed={0}/>
                : <p key={index} className="py-2">{item.name} · 無觀測時點</p>)}
        </div>
    </details>;
}

function ChannelEstimate({data,series,path,search}:{data:ReportData;series:Series;path:string;search:Search}) {
    const days=(label:string)=>data.metrics?.find(metric=>metric.label===label)?.value;
    const cumulative=days("有效累計觀看觀測");
    const points=data.rows.flatMap(row=>calendarDay(row.date)
        ? [{time:row.date,value:typeof row.views==="number"?row.views:null}] : []);
    const paged=data.total>data.rows.length;
    const alternatives=[["observed","相鄰日實測差"],["pred","估計可用"]] as const;
    return <section className={ui.panel+" mt-4 text-sm leading-relaxed"}>
        <h2 className="text-base font-semibold">{series.name}暫無可用數值</h2>
        <p className="mt-1 text-zinc-600 dark:text-zinc-300">
            {cumulative!=null && cumulative>0 && <>這段期間有 {count(cumulative)} 日累計觀看紀錄。</>}
            累計值是截至觀測當下的觀看總數。相鄰兩天都有紀錄才能算出實測差。{search.window||search.aggregation?'表中的七日移動估計為固定參考，圖表依所選窗口計算。':'七日移動估計則需要連續 7 天都有有效的每日估計。'}
        </p>
        {paged && cumulative && cumulative>0 && !points.some(point=>Number.isFinite(point.value))
            ? <p className="mt-2">有累計實測觀看的日期在其他頁，可用下方分頁查看。</p>
            : <ChannelViewValues points={points} paged={paged}/>}
        {alternatives.map(([mode,label])=>(days(label)??0)>0 &&
            <Link key={mode} className={ui.link+" mr-4 inline-flex min-h-11 items-center underline underline-offset-4"}
                href={path+queryString({...search,mode})}>切換至{mode==="pred"?"估計每日觀看":"相鄰日實測觀看差"}</Link>)}
        <ChartValues {...series} label={series.name} summary={series.name+"數值表格"} observed={0}/>
    </section>;
}

function ReportCharts({data,path,search,emptyHint}:{data:ReportData;path:string;search:Search;emptyHint:string}) {
    const series=data.series;
    if (!series?.length) return null;
    const available:Series[]=[], missing:Series[]=[];
    for (const item of series) (observed(item)?available:missing).push(item);
    if (!available.length && series.length===1 && /^\/channels\/\d+\/trends$/.test(path)
        && ["moving","observed","orig","pred"].includes(data.filters?.find(filter=>filter.key==="mode")?.value??""))
        return <ChannelEstimate data={data} series={series[0]} path={path} search={search}/>;
    const matrix=path==="/live/hours";
    return <>
      {reportComparisons(path,series).map(({heading,series:lines})=>{
        const shown=series.length===1 ? lines : lines.filter(observed);
        if (!shown.length) return null;
        if (compareOnOneAxis(shown,matrix)) return <section key={JSON.stringify([
            path,heading,shown.map(s=>s.name),shown[0].unit,shown[0].points[0].time,shown[0].points.at(-1)?.time,
        ])}>
            <SeriesCompareChart series={shown} label={data.title+" · "+heading} heading={heading}
                hourly={path.endsWith("/hours")} byDate={matrix}/>
        </section>;
        return <div key={heading}>
            {lines!==series && path.startsWith("/groups/") && <SectionHeading title={heading}/>}
            <div className={shown.length>1 ? "lg:grid lg:grid-cols-2 lg:gap-x-6" : undefined}>
            {shown.map((item,index)=>(
                <section key={item.name+index} className="min-w-0 [overflow-wrap:anywhere]">
                    <SectionHeading title={item.name} />
                    <div className={ui.panel}>
                        {item.points.length ? <TimeChart points={item.points} label={item.name} unit={item.unit} compact={shown.length>1} hourly={path.endsWith("/hours")}/>
                            : <Empty title="這個期間尚無觀測點" description={emptyHint} />}
                    </div>
                </section>
            ))}
            </div>
        </div>;
      })}
        {series.length>1 && missing.length>0 && <MissingCharts series={missing} hourly={path.endsWith("/hours")} mixed={available.length>0}/>}
    </>;
}

export async function ExpandedReport({
    apiPath,
    path,
    search,
    title,
    family,
    filterPath,
}: {
    apiPath: string;
    path: string;
    search: Search;
    title: string;
    family: string;
    filterPath?: string;
}) {
    const historical = /^\/channels\/\d+\/ai$/.test(path);
    const dailyTrend = path === "/live/trends/daily";
    const tagTrend = /^\/tags(?:\/\d+)?\/trends$/.test(path);
    const request = {...search};
    if (historical) delete request.history;
    // Old API links without window parameters use different weighting or rounding.
    // Ask for the displayed calculation on the first render as well as on submit.
    const movingChannel = /^\/channels\/\d+\/trends$/.test(path) && (search.mode === "moving" ||
        [search.mode,search.videos,search.orig,search.each].every(value=>value===undefined));
    if (tagTrend || dailyTrend || movingChannel) {
        request.window ??= "7";
        request.aggregation ??= tagTrend ? "sum" : "avg";
    }
    const [result, category] = await Promise.all([
        api<ReportData>(apiPath, request),
        categoryLabel(path.match(/^\/tags\/(\d+)\//)?.[1]),
    ]);
    if (!result.ok) {
        if (result.status === 404) notFound();
        const allTimeCapacity = /^\/channels\/\d+\/trends$/.test(path) && first(search.all) === '1' && result.status === 422;
        const rangeHref = allTimeCapacity ? path + queryString({ mode: first(search.mode) ?? 'moving', all: '0', days: '366',window:search.window,aggregation:search.aggregation }) : undefined;
        return <Unavailable path={path} search={search} status={result.status} title={title} capacity={allTimeCapacity} rangeHref={rangeHref} />;
    }
    if (!Array.isArray(result.response.data.columns) || !Array.isArray(result.response.data.rows)) {
        rejectMalformedPayload();
        return <Unavailable path={path} search={search} status={502} title={title} />;
    }
    const {data: raw, meta} = result.response;
    const comparison = /^\/(groups\/[^/]+\/live|keywords\/[^/]+\/live\/trends)$/.test(path);
    const {data:named,missing,usedAlias} = identifyMissingTags(comparison ? liveComparison(raw) : withObservationLinks(raw, path), path);
    const data = sourceBesideDate(named);
    const liveTags = path === "/live/tags";
    const systemGroup = /^\/groups\/[^/]+$/.test(path) && data.columns.some(c=>c.key==="filter");
    const eventHistory = /^\/ai\/(events\/\d+|days\/\d+\/events)\/history$/.test(path);
    const mobileCards = eventHistory || comparison || dailyTrend || liveTags || tagTrend || systemGroup
        || /^\/live\/(days(?:\/.*)?|periods|channels|continuous)$/.test(path)
        || /^\/tags(?:\/\d+)?\/live\/videos$/.test(path);
    const hasObservations = data.series?.some(observed);
    const termTrend = path==="/tags/compare" || /^\/keywords\/[^/]+\/groups\/trends$/.test(path);
    const groupTrend = /^\/groups\/[^/]+\/trends$/.test(path);
    const hourly = /^\/live\/(?:groups\/[^/]+\/)?hours$/.test(path);
    const foldRows = Boolean(data.series?.length) && !hasObservations
        && (comparison || termTrend || groupTrend || hourly || tagTrend || dailyTrend) && emptyObservations(data);
    const videoId = path.match(/^\/live\/videos\/([A-Za-z0-9_-]{1,32})\/trend$/)?.[1];
    const videoTitle = videoId ? await liveVideoTitle(videoId, data.title) : undefined;
    const liveDay = /^\/live\/days(?:\/|$)/.test(path);
    const calendar = liveDay ? liveCalendar(data,meta) : undefined;
    const reportTitle = data.title || title;
    const heading = category ? `${category} · ${reportTitle}` : historical ? "歷史分析 · "+reportTitle
        : path==="/live/hours" && reportTitle==="直播每小時觀測矩陣" ? "直播逐時趨勢與明細"
        : liveDay ? "每日直播排行" : videoId ? `${videoTitle || videoId} · 直播趨勢` : reportTitle;
    const lead = category && !(tagTrend && data.series?.[0]?.points.length) ? categoryRange(data,meta.coverage)
        : videoId ? <Link href={`/videos/${videoId}`} className={ui.link+" underline underline-offset-2"}>返回影片 · {videoId}</Link>
        : liveDay || path === "/live/periods" || path === "/live/channels" ? data.description || categoryRange(data,meta.coverage)
        : dayReport(path) ? categoryRange(data,meta.coverage) : reportDates(path,data,meta);
    if (/^\/channels\/\d+\/ai\/days$/.test(path) && search.event !== undefined)
        return <ChannelEventBoard data={data} meta={meta} path={path} search={search}/>;
    const daily = search.type === "week" ? null : channelDailyList(path, data);
    // Keyword clouds and day rankings are precomputed only for the top of the /keywords ranking
    // (runtime/schedules.report-caches.json); say so instead of a generic "no data".
    const uncachedKeyword = /^\/keywords\/[^/]+\/(cloud|days)$/.test(path) && !data.rows.length && !data.words?.length && !data.sections?.some((section) => section.rows.length);
    const keywordEmpty = { title: "這個關鍵字沒有預先計算的報表", description: "文字雲與逐日排行只為「標籤與關鍵字」排行前 50 名預先計算，每天更新兩次。這不代表來源沒有相關影片。" };
    const mayorCity = path === "/mayor" ? String((Array.isArray(search.city) ? search.city[0] : search.city) || "taipei").trim().toLowerCase() : path.match(/^\/mayor\/cities\/([^/]+)$/)?.[1]?.toLowerCase();
    const filters = data.filters || [];
    const candidate = candidateReport(path);
    // The daily summary can hold a value on the end date the chart leaves out; only a report without any is a gap.
    const gap = liveTrend(path) && !foldRows ? null : await reportGap(path,data,search,meta.coverage,
        taipeiCalendarDate(meta.requestedAt),report=>identifyMissingTags(report,path).data);
    // Without a stored record there is no earlier period to read either.
    const nothingStored = data.storedDates?.from === null;
    const cityRange = mayorCity && data.series?.length && !hasObservations && !nothingStored
        ? await otherCity(api,mayorCity,search,data) : undefined;
    const tabs = familyTabs(path, search, meta.coverage);
    // Only point at controls this page actually shows.
    const adjustable = filters.length > 0 || Boolean(data.tabRows?.length || calendar);
    const emptyHint = (adjustable ? "可在上方調整日期或篩選條件。"
        : "這頁的範圍固定，沒有日期或篩選選項。" + (tabs.length > 1 ? "可從上方改看其他報表。" : "")) + "未收錄不代表來源沒有發布內容。";
    const cloudGap = emptyCloud(path,data);
    const elsewhere = data.total===0 && !data.rows.length ? emptyElsewhere(path,search,meta.coverage) : undefined;
    const examples = rankingExamples(data,meta.coverage);
    const rankingDays = meta.coverage.appliedDiff === true ? dateAxis(data) : undefined;
    const missingDays = rankingDays?.filter(day=>day.status!=="available").length ?? 0;
    const dateOptions = (key?:string) => key==="rank-matrix"
        ? {dateView:"ranking" as const,differenceDays:rankingDays?.length,reversals:examples?.reversals}
        : key==="daily-metrics" ? {dateView:"totals" as const} : {};
    const dailyRanking = data.sections?.some(section=>section.key==="rank-matrix");
    const datedTrend = tagTrend || termTrend || groupTrend || Boolean(mayorCity) || /^\/channels\/\d+\/trends$/.test(path);
    const metrics = !daily && data.metrics?.length ? (
        <div className="metrics">
            {data.metrics.map((metric, index) => (
                <Metric
                    key={index}
                    {...metric}
                    detail={candidate ? metric.detail?.replace("個分類日桶","筆紀錄（4 類 × 7 天）") : metric.detail}
                    // A share metric (the /mayor person page's 「七日已觀測名單占比」, unit %) keeps one decimal like the city page.
                    value={metric.unit==='%'&&metric.value!==null&&Number.isFinite(metric.value)?share(metric.value):<ObservationValue value={metric.value}/>}
                    unit={metric.value===null||!Number.isFinite(metric.value)?undefined:metric.unit}
                />
            ))}
        </div>
    ) : null;
    const sourceDays = data.sections?.find(s=>s.key==="daily-source-totals")?.rows;
    const observedDays = typeof meta.coverage.observedDays==="number" ? meta.coverage.observedDays
        : sourceDays?.filter(row=>row.state==="已觀測").length;
    // The gap card already states the period, the groups and what was checked.
    const emptyTrend = Boolean(gap) && !hasObservations && (comparison || termTrend || dailyTrend || groupTrend || tagTrend);
    // Without an estimate, the recorded values come before the counts explaining why it is missing.
    const measuredFirst = /^\/channels\/\d+\/trends$/.test(path) && !hasObservations && data.series?.length===1
        && data.rows.some(row=>typeof row.views==="number");
    const matrix=path==='/live/hours';
    const points=videoId?data.series?.at(-1)?.points:data.series?.[0]?.points;
    const start=taipeiCalendarDate(matrix?data.series?.[0]?.name:points?.[0]?.time);
    const end=taipeiCalendarDate(matrix?data.series?.at(-1)?.name:points?.at(-1)?.time);
    const trendBody = <>
            {comparison && <LiveComparisonGuide data={data} />}
            {termTrend && data.series?.[0]?.points.length ? <p className={ui.note}>
                {data.series[0].points[0].time} 至 {data.series[0].points.at(-1)?.time} · 共 {data.series[0].points.length} 個時點，{data.trend?windowTitle(data.trend):"每點加總當日與前 6 天的數值"}。
            </p> : null}
            {/* Mayor pages show every candidate in the one share chart above, so no per-person raw charts. */}
            {!mayorCity && <ReportCharts data={data} path={path} search={search} emptyHint={emptyHint}/>}
    </>;
    return (
        <>
            <Heading
                title={heading}
                lead={lead}
                meta={meta}
                // The group directory and a word group's page date the hand-maintained list, not an observation.
                updatedLabel={/^\/groups(?:\/[^/]+)?$/.test(path) ? "名單最後編修" : undefined}
            />
            <DataNotice meta={meta} />
            {/* A lone tab (a content group's only report) is not a choice; the page title already names it. */}
            {tabs.length > 1 ? <Tabs items={tabs} active={path} /> : null}
            {path==='/tags/compare'&&<ComparisonControls sharedRange={!!data.trend} search={search} points={data.series?.[0]?.points}/> }
            {/* Live parts read view from the URL; the fallbacks render the same markup from this request's search (ISR pages need the boundary). */}
            {mayorCity && cities[mayorCity] ? (() => { const props = { city: mayorCity, sharedRange:!!data.trend, search, from: filters.find((filter) => filter.key === 'from')?.value, to: filters.find((filter) => filter.key === 'to')?.value }; return <Suspense fallback={<MayorSwitcher {...props} view={searchView(search)} />}><MayorSwitcherLive {...props} /></Suspense>; })() : null}
            {data.navigation?.length && !candidate && !calendar ? <Tabs label="報表切換" active={path} items={data.navigation.flatMap(item => {
                const href = safeReportHref(item.href);
                return href ? [{ href, label: item.label, active: item.active === true }] : [];
            })} /> : null}
            {calendar ? <LiveDayControls calendar={calendar} search={search} data={data} coverage={meta.coverage} datedPath={path!=="/live/days"}/> : dailyTrend && data.tabRows?.length ? (
                <DailyTrendControls path={path} rows={data.tabRows} filters={filters} search={search} coverage={meta.coverage}/>
            ) : <>
                {data.tabRows?.length ? <div className="mt-6"><ReportSwitches path={path} rows={data.tabRows}/></div> : null}
                {filters.length > 0 && !mayorCity && <ExpandedFilters sharedRange={!!data.trend} path={filterPath || path} search={search} filters={filters} range={meta.coverage} />}
            </>}
            {data.trend && <TrendControls key={JSON.stringify([path,search,start,end])} path={path} search={search}
                settings={data.trend} from={start} to={end||taipeiCalendarDate(meta.requestedAt)}/>}
            {data.analysis && <TrendRequest key={JSON.stringify(data.analysis)} analysis={data.analysis}/> }
            {(dailyTrend || tagTrend) && !gap && <TrendDates data={data} coverage={meta.coverage} live={dailyTrend}/>}
            {missing && <p className={ui.note}>
                部分分類在來源資料中只有編號。{usedAlias && "可核對的名稱採用本站群組設定，表格保留原編號。"}
                <a href={path+queryString(search)} className={ui.link+" ml-1 underline underline-offset-2"}>重新讀取分類</a>
            </p>}
            {liveTags && !data.rows.length && data.total===0 && <Empty
                title="這段期間沒有可排行的直播詞彙"
                description={`排行詞彙共 0 個。${sourceDays?.length ? `查詢 ${sourceDays.length} 日，來源已觀測 ${observedDays} 日。展開下方明細可查看每天的來源狀態。` : "可調整日期或分類再查詢。"}`}
            />}
            {mayorCity && data.series?.length ? <Suspense fallback={<MayorShare part="chart" checked={cityRange} city={mayorCity} series={data.series} search={search} rows={data.bucketCoverage ?? data.rows} view={searchView(search)} stored={data.storedDates} />}><MayorShareLive part="chart" stored={data.storedDates} checked={cityRange} city={mayorCity} series={data.series} search={search} rows={data.bucketCoverage ?? data.rows} /></Suspense> : null}
            {dailyRanking ? metrics : gap ?? (measuredFirst ? null : metrics)}
            {candidate && !gap && <CandidateDates path={path} data={data} search={search}/>}
            {data.words?.length ? (
                <>
                    <SectionHeading title={path.endsWith("/people")?"人物分布":"關鍵詞分布"} />
                    <ReportWordCloud words={data.words} />
                </>
            ) : null}
            {mayorCity && !hasObservations && (nothingStored || cityRange && !cityRange.evidence) ? <section className="my-4 text-sm leading-relaxed"><Elsewhere items={mayorElsewhere}/></section> : null}
            {mayorCity && data.series?.length ? <MayorShare part="candidates" city={mayorCity} series={data.series} search={search} rows={data.bucketCoverage ?? data.rows} view={searchView(search)} /> : null}
            {emptyTrend ? <details className="my-4 text-sm"><summary className="w-fit cursor-pointer py-3 font-medium">各組逐日數值與計算說明</summary><div className="space-y-3">{trendBody}</div></details> : trendBody}
            {measuredFirst && !gap && metrics}
            {/* Narrow sections (term/weight lists) keep to a readable width, sit side by side on wide
                screens and show their first rows; the rest stay in the same table behind a native toggle. */}
            {cloudGap && <CloudEmpty path={path} search={search} data={data} coverage={meta.coverage}/>}
            <div className={data.sections && data.sections.length > 1 && data.sections.every((section) => section.columns.length <= NARROW_SECTION_COLUMNS) ? "lg:grid lg:grid-cols-2 lg:gap-x-6" : undefined}>
            {data.sections?.filter((section) => !cloudGap && !provenanceSection(section)).map((section, index) => coverageSection(section) && section.rows.length ? (
                <details key={`${section.title}-${index}`} className="group mt-6 min-w-0">
                    <summary className="cursor-pointer py-2 text-base font-semibold">{section.key==="window-coverage"?`各群組每點回看 ${data.trend?.window??7} 天的資料涵蓋情形`:section.title}<span className="ml-2 text-sm font-normal text-zinc-500">{count(section.rows.length)}{section.key==="daily-source-totals"?" 個查詢日":" 筆"}</span></summary>
                    <ReportTable columns={section.columns} rows={section.rows} label={section.title} mobileCards={eventHistory||liveTags||dailyTrend} foldUniform/>
                </details>
            ) : (
                <section key={`${section.title}-${index}`} className={section.columns.length <= NARROW_SECTION_COLUMNS ? "max-w-xl min-w-0" : undefined}>
                    <SectionHeading title={section.title} />
                    {section.key === "rank-matrix" && <DailyRankingNote example={examples?.example} data={data} coverage={meta.coverage} path={path} search={search}/>}
                    {section.rows.length ? section.columns.length <= NARROW_SECTION_COLUMNS && section.rows.length > SECTION_PREVIEW_ROWS ? (
                        <div className={sectionPreview}>
                            <ReportTable columns={section.columns} rows={section.rows} label={section.title} mobileCards={eventHistory}
                                {...dateOptions(section.key)}/>
                            <details className="group">
                                <summary className={"mt-1 cursor-pointer py-3 text-sm " + ui.link}><span className="group-open:hidden">顯示全部 {count(section.rows.length)} 筆</span><span className="hidden group-open:inline">只顯示前 {SECTION_PREVIEW_ROWS} 筆</span></summary>
                            </details>
                        </div>
                    ) : <ReportTable columns={section.columns} rows={section.rows} label={section.title} mobileCards={eventHistory||liveTags||dailyTrend} foldUniform
                        {...dateOptions(section.key)}/> : section.key==="rank-matrix" && gap ? gap : <Empty {...(uncachedKeyword ? keywordEmpty : sectionEmpty(path,section.key,meta.coverage,emptyHint))} />}
                </section>
            ))}
            </div>
            {daily ? <ChannelDailyList list={daily}/> : data.rows.length > 0 ? (
                <ObservationRows data={data} fold={foldRows || Boolean(gap && !tagTrend) || Boolean(mayorCity && data.series?.length && !hasObservations)} title={liveTags?`直播詞彙排行 · 共 ${count(data.total)} 個詞彙`:"觀測資料"}>
                    {gap && metrics}
                    {rankingDays && rankingDays.length>0 && <p className="mb-2 text-sm text-zinc-600 dark:text-zinc-300">
                        差值按期間 {rankingDays.length} 天計算 · 有效資料 {rankingDays.length-missingDays} 天
                        {missingDays>0 && " · 缺日仍計入分母"}
                    </p>}
                    {/* A list of three columns or fewer (group, basis, count) keeps to a readable width;
                        wider tables use the whole column. */}
                    <div className={path==="/groups"
                        ? "max-w-3xl [&_td:first-child_.truncate]:whitespace-normal [&_td:first-child_.truncate]:[overflow-wrap:anywhere] [&_td:first-child_.truncate]:overflow-visible"
                        : path==="/live/periods" ? "sm:[&_:is(th,td)]:px-2"
                        : eventHistory ? "max-sm:[&_td:nth-child(2)]:order-first max-sm:[&_td:nth-child(2)]:col-span-full max-sm:[&_td:nth-child(2)]:font-semibold"
                        : data.columns.length <= NARROW_SECTION_COLUMNS ? "max-w-3xl" : undefined}>
                        <ReportTable columns={data.columns} rows={data.rows} label={data.title||title} mobileCards={mobileCards} paged={data.total>data.rows.length}
                            rawFirst={dailyRanking} dateView={dailyRanking?"detail":datedTrend?"trend":undefined} foldUniform/>
                    </div>
                </ObservationRows>
            ) : !gap && !liveTags && !data.words?.length &&
              !data.series?.length ? (
                data.sections?.some(section => !provenanceSection(section)) ? null
                    : path==="/live/continuous" && data.total===0 ? <LiveEmpty path={path} apiPath={apiPath} search={search} hours={filters.find(filter=>filter.key==="hours")?.value}/>
                    : <Empty {...(uncachedKeyword ? keywordEmpty : data.total===0 && /^\/tags\/\d+\/live\/videos$/.test(path) ? {title:"這個範圍沒有記錄來源峰值的直播",description:"這份排行只列有來源峰值的日誌。每日直播排行也計入有效取樣，可能仍有資料。"} : {description:emptyHint})} />
            ) : null}
            {data.sections?.filter((section) => provenanceSection(section) && section.rows.length).map((section, index) => (
                <details key={`${section.title}-${index}`} className="group mt-6 min-w-0">
                    <summary className="cursor-pointer py-2 text-base font-semibold">{section.title}<span className="ml-2 text-sm font-normal text-zinc-600 dark:text-zinc-400">{count(section.rows.length)} 筆</span></summary>
                    <ReportTable columns={section.columns} rows={section.rows} label={section.title} foldUniform/>
                </details>
            ))}
            {uncachedKeyword && <p className="text-sm"><Link className="text-brand-700 hover:underline dark:text-brand-400" href="/keywords">查看關鍵字排行 →</Link></p>}
            {elsewhere && <section className="my-4 text-sm leading-relaxed"><Elsewhere items={elsewhere}/></section>}
            <Pagination collection={data} search={search} path={path} />
            <ReportMethod path={path} description={data.description} meta={meta} notes={[...(data.notes ?? []), ...(family === 'live' ? liveCoverageNotes(meta.coverage) : [])]} />
        </>
    );
}

