import type {DefaultWindow} from "./default-window";
import {WindowNotice} from "./WindowNotice";
import Link from "next/link";
import type {ChannelInsights, ChannelDistribution} from "../../../../shared/people";
import type {ReportMeta, Search} from "@/lib/api";
import {count, first, share} from "@/lib/format";
import {familyTabs} from "@/lib/report-navigation";
import {queryString} from "@/lib/query-string";
import {reportStyle as ui} from "@/lib/report-styles";
import {DataNotice, Heading, Tabs} from "../ReportUI";
import {ReportMethod} from "../ReportMethod";
import Sparkline, {DIRECTION_TEXT, seriesDirection} from "../Sparkline";
import {distributionColors} from "./distribution-colors";
import {RangePicker, ToneBar, toneTotal} from "./ObservationControls";
import {ObservationEmpty} from "./ObservationEmpty";
import {ObservationTrend} from "./ObservationTrend";
import {ChannelAvatar} from "../ChannelAvatar";
import {PersonAvatar} from "./PersonAvatar";
import {PeopleEventCard} from "./PeopleEventCard";

const secondary = "text-sm text-zinc-600 dark:text-zinc-400";
const heading = "text-lg font-semibold";
const rule = "border-zinc-200 dark:border-zinc-800";
const dimensions = {camp: "政黨角度", angle: "報導視角", category: "新聞分類"};
type Dimension = keyof typeof dimensions;
const UNKNOWN = "無法判斷";
/** No event was classified: a 100% bar would present missing evidence as a finding. */
const unclassified = (rows: ChannelDistribution[]) => rows.length > 0 && rows.every(row => row.label === UNKNOWN);
const notes = [
    "事實報導著重經過與數據。引述說法保留發言者立場，多方並陳呈現不同觀點。不涉及政黨和政治報導的中立分開計算。證據不足仍列無法判斷。",
    "部分舊資料依事件類別和摘要辨識災情、交通、案件等焦點，標明整理依據，原始判讀可在事件頁查閱。",
    "每天取這個頻道最新且已發布的單日分析。跨日延續的新聞會在各日分別計入。缺少分析的日期不補零。",
    "陣營與角度取自事件分析，整理成相同類別後按事件數計算占比。其他描述保留在事件原文中。每個類別內的影片只計一次，同一支影片可能出現在不同類別。",
    "民進黨、國民黨、民眾黨與中共分別歸入泛綠、泛藍、泛白與泛紅。報導視角僅合併台灣、中國及美國的明確標示。",
    "人物排行按事件提及數排序，最多列出 30 人。同名者可能合併，別名可能分開。事件提及某人，不表示每支引用影片都提到他。",
    "人物頭貼取自新文易數（tag.observe.tw）的同名關鍵字，同名人物可能共用圖片。",
    "語氣分析按人物與影片配對計數，限有標題原文可核對的配對。同一支影片可分別評估多人。尚未分析的配對不列入分母，無法判斷則單獨列出。",
    "標題措辭只呈現報導語氣，不能推定整個頻道的政治傾向、當事人立場或社會民意。",
];

function Overview({data}: {data: ChannelInsights}) {
    const {coverage, trend, tones} = data;
    const n = toneTotal(tones);
    return <div className={ui.panel+" grid min-w-0 gap-5 lg:grid-cols-[2fr_3fr] lg:gap-6 lg:p-5"}>
        <div className={"min-w-0 border-b pb-5 lg:border-r lg:border-b-0 lg:pr-6 lg:pb-0 "+rule}>
            <dl className="grid grid-cols-3 gap-2 tabular-nums">
                {[
                    ["頻道事件", count(data.events)],
                    ["引用影片", count(data.videos)],
                    ["已分析天數", count(coverage.observedDays)+" / "+count(coverage.days)],
                ].map(([label, value]) => <div key={label}>
                    <dt className="text-[13px] text-zinc-600 dark:text-zinc-400">{label}</dt>
                    <dd className="mt-1 text-xl font-semibold tracking-tight sm:text-2xl">{value}</dd>
                </div>)}
            </dl>
            <h2 className={"mt-4 mb-2 flex flex-wrap items-baseline gap-x-2 border-t pt-4 text-base font-semibold "+rule}>
                人物報導語氣
                {n > 0 && <span className="text-xs font-normal text-zinc-600 dark:text-zinc-400">{count(n)} 筆人物與影片配對</span>}
            </h2>
            {n ? <>
                <ToneBar tones={tones}/>
                <p className="mt-2 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                    只計有標題原文可核對的分析。同一支影片可分別評估多人，未分析的配對不計入比例。
                </p>
            </> :
                <p className={secondary}>目前沒有可核對的標題語氣分析，仍可查看事件與提及人物。</p>}
        </div>
        {coverage.days === 1 ? <div className="min-w-0 self-center">
            <h2 className="mb-3 font-semibold">當日事件</h2>
            <Link className={ui.link} prefetch={false} href={`/channels/${data.channelId}/ai/days?date=${coverage.to}`}>查看 {coverage.to} 每日分析 →</Link>
        </div> : <ObservationTrend trend={trend} channelId={data.channelId}/>}
    </div>;
}

function Distribution({rows, dimension, events, path, search}: {
    rows: ChannelDistribution[]; dimension: Dimension; events: number; path: string; search: Search;
}) {
    const selected = first(search[dimension]);
    const missing = unclassified(rows);
    const entries = rows.map(row => {
        const percent = 100 * row.events / events;
        const active = row.label === selected;
        const href = path + queryString({...search, offset: undefined, [dimension]: active ? undefined : row.label}) + "#channel-events";
        return <li key={row.label}>
            <Link className={"group block rounded-md px-2 py-1.5 text-sm hover:bg-zinc-100 dark:hover:bg-zinc-800 " +
                (active ? "bg-brand-50 text-brand-700 dark:bg-brand-950 dark:text-brand-300" : "")}
                href={href} prefetch={false} aria-current={active ? "true" : undefined}>
                <span className="flex items-baseline justify-between gap-2">
                    <span className="min-w-0 font-medium group-hover:underline [overflow-wrap:anywhere]">
                        <span className="sr-only">{active ? "取消" : "篩選"}{dimensions[dimension]}</span>{row.label}
                    </span>
                    <span className="shrink-0 text-xs tabular-nums text-zinc-600 dark:text-zinc-400">
                        {count(row.events)} 則 · {count(row.videos)} 支{!missing && <span className="inline-block min-w-15 text-right font-medium text-zinc-900 dark:text-zinc-100">{share(percent)}%</span>}
                    </span>
                </span>
                {!missing && <span aria-hidden="true" className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                    <span className={"block h-full rounded-full " + ((dimension !== "category" && distributionColors[row.label]) || "bg-zinc-700 dark:bg-zinc-300")}
                        style={{width: percent+"%"}}/>
                </span>}
            </Link>
        </li>;
    });
    return <section className="min-w-0">
        <h3 className="mb-2 px-2 text-base font-semibold">{dimensions[dimension]}</h3>
        <ul>{entries.slice(0, 4)}</ul>
        {entries.length > 4 && <details open={rows.slice(4).some(row => row.label === selected)}>
            <summary className={"cursor-pointer p-2 text-sm "+ui.link}>其餘 {entries.length - 4} 類</summary>
            <ul>{entries.slice(4)}</ul>
        </details>}
    </section>;
}

function PeopleRanking({data, pictures}: {data: ChannelInsights; pictures?: Map<string,string>}) {
    const {coverage, ranking, channelId} = data;
    const range = {date: coverage.to, days: String(coverage.days)};
    const rows = ranking.map((person, i) => {
        const values = person.trend.map(point => point.events);
        const chartLabel = person.trend.map(point => point.date.slice(5).replace("-", "/")+" "+(point.events === null ? "缺少分析" : count(point.events)+" 則")).join("、");
        return <li key={person.name}>
            <Link prefetch={false} href={`/people/${encodeURIComponent(person.name)}` + queryString({...range, channelId: String(channelId)})+"#timeline"}
                className="group grid min-w-0 grid-cols-[1.5rem_1fr] items-center gap-x-2 gap-y-2 rounded-lg py-3 text-sm hover:bg-zinc-50 sm:max-lg:grid-cols-[2rem_1fr_1fr] sm:max-lg:gap-4 sm:max-lg:px-2 dark:hover:bg-zinc-900">
                <span aria-hidden="true" className={"self-start text-center tabular-nums sm:max-lg:self-center "+(i < 3 ? ui.link : secondary)}>{i+1}</span>
                <div className="flex min-w-0 items-center justify-between gap-3 pr-2">
                    <span className="flex min-w-0 items-center gap-2">
                        <PersonAvatar name={person.name} src={pictures?.get(person.name)} size={28}/>
                        <span className="min-w-0">
                            <span className="block text-base font-semibold [overflow-wrap:anywhere] group-hover:text-brand-700 group-hover:underline dark:group-hover:text-brand-400">{person.name}</span>
                            <span className="text-xs tabular-nums text-zinc-600 dark:text-zinc-400">{count(person.events)} 則事件 · {count(person.videos)} 支引用影片</span>
                        </span>
                    </span>
                    {coverage.days > 1 && <span title={"事件走勢 · "+chartLabel} aria-hidden="true" className={"shrink-0 "+DIRECTION_TEXT[seriesDirection(values)]}>
                        <Sparkline values={values} className="h-7 w-14 lg:w-24"/>
                    </span>}
                </div>
                <div className="col-start-2 min-w-0 sm:max-lg:col-start-auto"><ToneBar tones={person.tones} compact/></div>
            </Link>
        </li>;
    });
    return <section id="channel-people" className={"min-w-0 scroll-mt-24 lg:border-l lg:pl-6 "+rule}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className={heading}>常見人物與報導語氣</h2>
            <Link href={"/people"+queryString(range)} className={ui.link+" py-1 text-sm"} prefetch={false}>全站人物排行 →</Link>
        </div>
        {rows.length ? <>
            <p className={secondary+" mt-1 mb-3"}>依提及人物的事件數排序。選取姓名，查看這個頻道的相關報導與標題原文。</p>
            <ol className="divide-y divide-zinc-200 dark:divide-zinc-800">{rows.slice(0, 5)}</ol>
            {rows.length > 5 && <details>
                <summary className={"cursor-pointer border-t py-3 text-sm "+rule+" "+ui.link}>更多人物（第 6–{rows.length} 名）</summary>
                <ol start={6} className="divide-y divide-zinc-200 dark:divide-zinc-800">{rows.slice(5)}</ol>
            </details>}
        </> : <p className={secondary+" mt-2"}>這段期間的事件沒有列出可辨識的人名。</p>}
    </section>;
}

function Timeline({data, path, search}: {data: ChannelInsights; path: string; search: Search}) {
    const {offset, limit, total, timeline, coverage} = data;
    const active = (Object.keys(dimensions) as Dimension[]).filter(key => first(search[key]));
    const href = (patch: Search) => path + queryString({...search, offset: undefined, ...patch}) + "#channel-events";
    const pageLink = (next: number, label: string) =>
        <Link className={ui.button} prefetch={false} href={href({offset: String(next)})}>{label}</Link>;
    return <section id="channel-events" tabIndex={-1} className={"min-w-0 scroll-mt-24 border-t pt-5 lg:col-start-1 lg:row-start-1 lg:border-t-0 lg:pt-0 "+rule}>
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 className={heading}>頻道事件</h2>
            <span className={secondary}>{count(total)} 則</span>
            <a className={ui.link+" ml-auto py-1 text-sm"} href="#channel-distribution">回到報導分布 ↑</a>
        </div>
        {active.length > 0 && <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
            {active.map(key => <Link key={key} className={ui.button+" min-w-0 [overflow-wrap:anywhere]"} prefetch={false}
                href={href({[key]: undefined})}>
                <span><span className="sr-only">移除篩選</span>{dimensions[key]} · {first(search[key])} <span aria-hidden="true">×</span></span>
            </Link>)}
            <Link prefetch={false} className={ui.link+" py-2"} href={href({camp: undefined, category: undefined, angle: undefined})}>清除篩選</Link>
        </div>}
        <div className="max-w-3xl divide-y divide-zinc-200 dark:divide-zinc-800">
            {timeline.map(event => <PeopleEventCard key={event.href} event={event} days={coverage.days} date={coverage.to}/>)}
        </div>
        {!timeline.length && <p className={secondary+" py-4"}>
            {offset > 0 ? "這一頁沒有事件。" : "沒有事件符合目前的篩選，請清除或調整條件。"}
        </p>}
        {(offset > 0 || total > limit) && <nav aria-label="事件分頁" className="flex flex-wrap items-center gap-3 text-sm">
            {timeline.length > 0 && <span className={secondary+" mr-auto"}>第 {count(offset+1)}–{count(offset+timeline.length)} 則，共 {count(total)} 則</span>}
            {offset > 0 && pageLink(Math.max(0,offset-limit), "← 上一頁")}
            {offset+limit < total && pageLink(offset+limit, "下一頁 →")}
        </nav>}
    </section>;
}

export function ChannelInsightsBoard({data, meta, search, pictures, window}: {window?:DefaultWindow; pictures?: Map<string,string>; data: ChannelInsights; meta: ReportMeta; search: Search}) {
    const {coverage: c, channelId} = data;
    const path = `/channels/${channelId}/insights`;
    const range = {date: c.to, days: String(c.days)};
    const filters = {...search, ...range};
    const missing = ([["camp", data.camps], ["angle", data.angles], ["category", data.categories]] as const)
        .filter(([, rows]) => unclassified(rows)).map(([key]) => dimensions[key]);
    const allMissing = missing.length === 3;
    return <div className="min-w-0 [overflow-wrap:anywhere]">
        <Heading title={<span className="flex items-center gap-2">
            <ChannelAvatar avatar={data.channelAvatar} title={data.channelTitle} size={28}/>
            <span>{data.channelTitle} 報導分析</span>
        </span>} meta={meta} lead={c.from === c.to ? c.to : c.from+" 至 "+c.to}/>
        <DataNotice meta={meta}/>
        <WindowNotice path={path} coverage={data.coverage} original={window?.original}/>
        <Tabs items={familyTabs(path, search, meta.coverage)} active={path}/>
        <div className="mb-4 flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
            <RangePicker path={path} search={search} days={c.days} date={c.to}/>
            {data.events > 0 && <div className="flex flex-wrap gap-x-5 text-sm">
                <Link className={"inline-flex min-h-11 items-center "+ui.link} prefetch={false} href={"/ai/aspects"+queryString(range)}>跨頻道比較 →</Link>
                <Link className={"inline-flex min-h-11 items-center hover:underline "+secondary} prefetch={false} href={`/channels/${channelId}/ai?history=1`}>歷史模型評分</Link>
            </div>}
        </div>
        {((c.observedDays > 0 && c.observedDays < c.days) || c.withheldSources > 0 || c.unresolvedVideos > 0) && <aside role="status" className="mb-4 text-sm text-amber-800 dark:text-amber-300">
            {c.observedDays > 0 && c.observedDays < c.days && <>有 {count(c.days-c.observedDays)} 天缺少分析，未計入統計。</>}
            {c.withheldSources > 0 && <> 暫不顯示 {count(c.withheldSources)} 筆來源分析。</>}
            {c.unresolvedVideos > 0 && <> 無法核對 {count(c.unresolvedVideos)} 筆影片引用，已從影片數排除。</>}
        </aside>}
        {data.events > 0 ? <div className="space-y-8">
            <Overview data={data}/>
            <section id="channel-distribution" className="scroll-mt-24">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className={heading}>報導分布</h2>
                    <div className="flex gap-4 text-sm">
                        <a href="#channel-people" className={"py-1 "+ui.link}>看人物 ↓</a>
                        <a href="#channel-events" className={"py-1 "+ui.link}>看事件 ↓</a>
                    </div>
                </div>
                {!allMissing && <p className={"mt-1 "+secondary}>依事件數計算占比，另列引用影片支數。選取類別可篩選下方事件，期間統計維持不變。</p>}
                {missing.length > 0 && <p className={"mt-1 "+secondary}>
                    {allMissing ? "" : missing.join("、")+"："}這 {count(data.events)} 則事件的摘要沒有標示，或依據不足，因此不列占比。{allMissing && "選取類別仍可篩選下方事件。"}
                </p>}
                <div className="mt-4 grid gap-5 md:grid-cols-3 md:gap-4">
                    <Distribution rows={data.camps} dimension="camp" events={data.events} path={path} search={filters}/>
                    <Distribution rows={data.angles} dimension="angle" events={data.events} path={path} search={filters}/>
                    <Distribution rows={data.categories} dimension="category" events={data.events} path={path} search={filters}/>
                </div>
                {!allMissing && <p className={"mt-3 "+secondary}>陣營與角度是 AI 對事件報導方式的描述，不能據此認定頻道的政治立場。</p>}
            </section>
            <div className={"grid gap-7 border-t pt-5 lg:grid-cols-[minmax(0,2fr)_minmax(20rem,1fr)] "+rule}>
                <PeopleRanking data={data} pictures={pictures}/>
                <Timeline path={path} search={filters} data={data}/>
            </div>
        </div> : <ObservationEmpty checked={window?.checked} title={c.observedDays ? "這段期間沒有列出事件" : "這段期間尚無每日分析"}
            path={path} search={search} coverage={c} source={{kind: "channel", channelId}}>
                <div className="flex flex-wrap gap-x-5">
                    <Link className={"inline-flex min-h-11 items-center "+ui.link} prefetch={false} href={"/ai/aspects"+queryString(range)}>同期間跨頻道比較 →</Link>
                    <Link className={"inline-flex min-h-11 items-center "+ui.link} prefetch={false} href={`/channels/${channelId}/ai?history=1`}>歷史模型評分 →</Link>
                </div>
                <p className="text-[13px] leading-relaxed text-zinc-600 dark:text-zinc-400">歷史評分是舊模型對整個頻道的描述，不分期間，不能與每日事件的統計直接比較。</p>
            </ObservationEmpty>}
        <ReportMethod path={path} meta={meta} notes={notes}/>
    </div>;
}
