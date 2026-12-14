import Link from "next/link";
import {mediaTones, type PeopleCoverage, type PeopleReport, type PersonReport} from "../../../../shared/people";
import {SEARCH_MAX_LENGTH} from "../../../../shared/report-limits";
import type {ReportMeta, Search} from "@/lib/api";
import {count, first} from "@/lib/format";
import {queryString} from "@/lib/query-string";
import {reportStyle as ui} from "@/lib/report-styles";
import {DataNotice, Empty, Heading} from "@/components/ReportUI";
import {ReportMethod} from "@/components/ReportMethod";
import Sparkline, {DIRECTION_TEXT, seriesDirection} from "@/components/Sparkline";
import {RangePicker, ToneBar, toneTotal} from "./ObservationControls";
import {ObservationTrend} from "./ObservationTrend";
import {PeopleEventCard} from "./PeopleEventCard";

const minor = "text-sm text-zinc-600 dark:text-zinc-400";
const divided = "divide-y divide-zinc-200 dark:divide-zinc-800";
const notes = [
    "人物來自已發布的頻道每日事件，依來源人名彙整。同名者可能混在一起，不同寫法可能分開計算。",
    "頻道事件按各頻道每日的事件逐則計算，同一件新聞可有多家頻道報導。引用影片依影片識別碼去重，僅代表該事件引用，未必每支都提到此人。",
    "報導語氣取自影片標題中可核對的人名與摘錄。每位人物每支影片最多計一次，缺少分析的影片不列入比例。這項 AI 判讀無法代表完整節目、人物本人的主張或公眾意見。",
];
const personPath = (name: string) => "/people/"+encodeURIComponent(name);
const rangeOf = (coverage: PeopleCoverage) => ({days: String(coverage.days), date: coverage.to});
const shortDate = (date: string) => date.slice(5).replace("-", "/");

function Coverage({coverage: c}: {coverage: PeopleCoverage}) {
    const partial = c.observedDays < c.days || c.withheldSources > 0 || c.unresolvedVideos > 0;
    return <p role="status" className={"mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums "+minor}>
        <span>{c.from === c.to ? c.to : c.from+" 至 "+c.to}</span>
        <span>已分析 {count(c.observedDays)} / {count(c.days)} 天 · {count(c.channels)} 個頻道</span>
        {partial && <span className="text-amber-800 dark:text-amber-300">
            {[c.observedDays < c.days && "缺少 "+count(c.days - c.observedDays)+" 天",
                c.withheldSources > 0 && count(c.withheldSources)+" 筆分析暫不顯示",
                c.unresolvedVideos > 0 && count(c.unresolvedVideos)+" 筆影片引用待核對"].filter(Boolean).join("，")}
        </span>}
    </p>;
}

/** Return to the new results, even when a long timeline shrinks to just one item. */
function Pages({data, search, path, anchor}: {data: PeopleReport | PersonReport; search: Search; path: string; anchor: string}) {
    const {offset, limit, total} = data;
    if (!offset && total <= limit) return null;
    const url = (start: number) => path + queryString({...search, ...rangeOf(data.coverage), offset: String(start)}) + "#"+anchor;
    return <nav className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm" aria-label="頁碼">
        <span className={minor}>{offset < total && `第 ${count(offset+1)}–${count(Math.min(offset+limit,total))} 筆 · `}共 {count(total)} 筆</span>
        <div className="flex gap-2">
            {offset > 0 && <Link prefetch={false} className={ui.button} href={url(Math.max(0,offset-limit))}>← 上一頁</Link>}
            {offset + limit < total && offset + limit <= 100000 && <Link prefetch={false} className={ui.button} href={url(offset+limit)}>下一頁 →</Link>}
        </div>
    </nav>;
}

function Discovery({data, search}: {data: PeopleReport; search: Search}) {
    const q = first(search.q)?.trim();
    const range = rangeOf(data.coverage);
    const hasTones = data.ranking.some(row => toneTotal(row.tones));
    const columns = hasTones
        ? "lg:grid-cols-[minmax(0,1fr)_9rem_7rem_6rem_6rem_minmax(0,1fr)]"
        : "lg:grid-cols-[minmax(0,1fr)_12rem_10rem_9rem_9rem]";
    return <section id="ranking" className="mt-6 scroll-mt-24">
        <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
                <h2 className="font-semibold">{q ? "搜尋結果" : "熱門人物"} <span className={"font-normal "+minor}>· {count(data.total)} 人</span></h2>
                <p className={"mt-1 "+minor}>依提及人物的頻道事件數排序，點選人名查看來源。</p>
            </div>
            <form method="get" action="/people" role="search" aria-label="搜尋人物" className="flex w-full max-w-full flex-wrap sm:w-auto items-center gap-2">
                <input type="hidden" name="days" value={range.days}/>
                <input type="hidden" name="date" value={range.date}/>
                <input key={q} name="q" type="search" aria-label="人物姓名" className={ui.input+" w-44 min-w-0 flex-1"}
                    maxLength={SEARCH_MAX_LENGTH} defaultValue={q} placeholder="輸入姓名"/>
                <button className={ui.primary}>搜尋</button>
                {q && <Link className={ui.link+" text-sm"} prefetch={false} href={"/people"+queryString(range)}>清除</Link>}
            </form>
        </div>
        {data.ranking.length ? <>
            <div className={"mt-4 hidden items-center gap-3 rounded-md bg-zinc-100 px-3 py-2 text-right text-sm text-zinc-600 lg:grid dark:bg-zinc-900 dark:text-zinc-400 "+columns} aria-hidden="true">
                <span className="text-left">人物</span><span className="text-center">事件走勢</span>
                <span>頻道事件</span><span>引用影片</span><span>頻道</span>{hasTones && <span className="pl-3 text-left">報導語氣 · 已分析影片</span>}
            </div>
            <ol className={divided+" mt-2 lg:mt-0"} start={data.offset+1}>
                {data.ranking.map((person,i) => {
                    const rank = data.offset + i + 1;
                    const analysed = toneTotal(person.tones);
                    const values = person.trend.map(p => p.events);
                    const trendLabel = person.trend.map(p => shortDate(p.date)+" "+(p.events == null ? "缺少資料" : count(p.events)+" 則")).join("、");
                    return <li key={person.name}>
                        <Link href={personPath(person.name)+queryString(range)} prefetch={false}
                            aria-label={`${person.name}，${count(person.events)} 則事件，${count(person.videos)} 支引用影片，${count(person.channels)} 個頻道，已分析 ${count(analysed)} 則標題，查看人物動向`}
                            className={"group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 py-4 text-sm tabular-nums hover:bg-zinc-50 lg:px-3 dark:hover:bg-zinc-900 "+columns}>
                            <span className="flex min-w-0 items-center gap-3">
                                <span aria-hidden="true" className={"min-w-6 text-right font-medium "+(rank <= 3 ? "text-brand-700 dark:text-brand-400" : minor)}>{rank}</span>
                                <span className="min-w-0 [overflow-wrap:anywhere]">
                                    <span className="block text-base font-semibold group-hover:text-brand-700 group-hover:underline dark:group-hover:text-brand-400">{person.name}<span aria-hidden="true" className="ml-1.5 text-brand-700 dark:text-brand-400">›</span></span>
                                    <span className="text-xs text-zinc-600 dark:text-zinc-400">最近提及 {shortDate(person.latestDate)}</span>
                                </span>
                            </span>
                            <span className={"mx-auto "+DIRECTION_TEXT[seriesDirection(values)]} role="img" aria-label={"事件走勢 "+trendLabel} title={trendLabel}>
                                <Sparkline values={values} className="h-8 w-20 sm:w-28"/>
                            </span>
                            <span className="col-span-2 flex flex-wrap items-baseline gap-x-4 gap-y-1 lg:contents">
                                <span className="text-right"><strong className="text-base">{count(person.events)}</strong><span className="ml-1 lg:sr-only">則事件</span></span>
                                <span className="text-right">{count(person.videos)}<span className="ml-1 lg:sr-only">支引用影片</span></span>
                                <span className="text-right">{count(person.channels)}<span className="ml-1 lg:sr-only">個頻道</span></span>
                            </span>
                            {hasTones && <div className="col-span-2 min-w-0 lg:col-span-1 lg:pl-3">{analysed>0&&<p className="mb-1.5 text-[13px] text-zinc-600 dark:text-zinc-400">已分析 {count(analysed)} 則標題</p>}<ToneBar tones={person.tones} compact/></div>}
                        </Link>
                    </li>;
                })}
            </ol>
            {!hasTones && <p className={minor}>本頁人物尚無可核對的標題語氣分析。</p>}
        </> : <Empty title={q ? "這段期間找不到符合的人物" : "這段期間暫無人物資料"} description={q ? "可換用其他姓名寫法，或放寬觀測期間。" : "請調整觀測期間，尚未收錄的日期不算作零。"}/>}
        <Pages data={data} path="/people" search={search} anchor="ranking"/>
    </section>;
}

function PersonSummary({data}: {data: PersonReport}) {
    const analysed = toneTotal(data.tones);
    return <div className={ui.panel+" mt-5 grid min-w-0 gap-5 lg:grid-cols-[2fr_3fr] lg:gap-6 lg:p-5"}>
        <div className="min-w-0 space-y-4 border-b border-zinc-200 pb-5 lg:border-r lg:border-b-0 lg:pr-6 lg:pb-0 dark:border-zinc-800">
            <dl className="grid grid-cols-3 gap-2 tabular-nums">
                {([["頻道事件",data.events],["引用影片",data.videos],["報導頻道",data.channels]] as const).map(([title, value]) =>
                    <div key={title}><dt className={minor}>{title}</dt><dd className="mt-1 text-xl font-semibold tracking-tight sm:text-2xl">{count(value)}</dd></div>)}
            </dl>
            <div className="space-y-2 border-t border-zinc-200 pt-4 dark:border-zinc-800">
                <h2 className="text-base font-semibold">報導語氣 {analysed > 0 && <span className={"font-normal "+minor}>· 已分析 {count(analysed)} 支</span>}</h2>
                {analysed ? <ToneBar tones={data.tones}/> : <p className={minor}>尚無可核對的人物語氣分析。</p>}
                <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                    僅分析影片標題對此人的描述。事件引用的影片未必都提到此人，未分析的影片不計入比例。
                </p>
            </div>
        </div>
        {data.trend.length === 1 ? <div className="self-center">
            <h2 className="mb-1 text-base font-semibold">當日報導</h2>
            <a className={ui.link+" inline-block py-2 text-sm"} href="#timeline">查看 {data.coverage.to} 的相關事件 →</a>
        </div> : <ObservationTrend trend={data.trend} person={data.name}/>}
    </div>;
}

function PersonDetail({data, search}: {data: PersonReport; search: Search}) {
    const path = personPath(data.name);
    const range = rangeOf(data.coverage);
    const channelId = first(search.channelId);
    const tone = first(search.tone);
    const selectedMedia = data.media.find(m => String(m.channelId) === channelId);
    const filtered = Boolean(tone || channelId);
    const timelineUrl = (changes: Search) => path + queryString({...range, limit: search.limit, channelId, tone, ...changes}) + "#timeline";
    const all = timelineUrl({channelId: undefined, tone: undefined});
    const row = (channel: PersonReport["media"][number]) => {
        const active = selectedMedia === channel;
        return <li key={channel.channelId}>
            <Link href={timelineUrl({channelId: active ? undefined : String(channel.channelId)})}
                prefetch={false} aria-current={active ? "true" : undefined}
                className="group block space-y-2 rounded-md px-2 py-3 hover:bg-zinc-50 aria-current:bg-brand-50 dark:hover:bg-zinc-900 dark:aria-current:bg-brand-950">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                    <span className="text-sm font-semibold group-hover:text-brand-700 group-hover:underline dark:group-hover:text-brand-400">{channel.channelTitle}</span>
                    <span className="text-xs tabular-nums text-zinc-600 dark:text-zinc-400">{count(channel.events)} 則 · {count(channel.videos)} 支影片</span>
                </div>
                {toneTotal(data.tones) > 0 && <ToneBar tones={channel.tones} compact/>}
                {active && <span className={ui.link+" text-xs"}>清除此頻道篩選 ×</span>}
            </Link>
        </li>;
    };

    if (!data.events) return <Empty title="這段期間尚無相關事件" description="請試試其他日期或姓名寫法，部分頻道可能還沒有發布分析。"/>;
    return <>
        <PersonSummary data={data}/>
        <div className="mt-7 grid gap-7 lg:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)]">
            <section id="timeline" className="min-w-0 scroll-mt-24">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className="text-lg font-semibold">事件時間線 <span className={"font-normal "+minor}>· {count(data.total)} 則</span></h2>
                    <a className={ui.link+" text-sm lg:hidden"} href="#media">頻道比較 ↓</a>
                </div>
                {(tone || toneTotal(data.tones) > 0) && <nav className="mt-2 flex flex-wrap gap-1.5" aria-label="依報導語氣篩選時間線">
                    {[undefined, ...mediaTones.filter(t => data.tones[t] || t === tone)].map(value => <Link key={value || "all"} href={timelineUrl({tone:value})}
                        prefetch={false} aria-current={tone === value ? "true" : undefined}
                        className="inline-flex min-h-10 items-center rounded-full border border-zinc-200 px-3 text-sm hover:border-zinc-400 aria-current:border-brand-700 aria-current:bg-brand-50 aria-current:font-medium aria-current:text-brand-700 dark:border-zinc-700 dark:aria-current:border-brand-400 dark:aria-current:bg-brand-950 dark:aria-current:text-brand-300">
                        {value ?? "全部"}
                    </Link>)}
                </nav>}
                {filtered && <p className={minor+" mt-2 flex flex-wrap items-center gap-x-3 gap-y-1"}>
                    <span>目前篩選 · {[channelId && (selectedMedia?.channelTitle || "頻道 #"+channelId),tone].filter(Boolean).join(" · ")}</span>
                    <Link href={all} prefetch={false} className={ui.link}>清除篩選 ×</Link>
                </p>}
                {data.timeline.length ? <div className={divided}>
                    {data.timeline.map(event => <PeopleEventCard key={event.href} event={event} person={data.name}
                        date={data.coverage.to} days={data.coverage.days}/>)}
                </div> : <Empty title="找不到符合條件的事件" description="可清除篩選或調整期間。未分析語氣的事件只會出現在「全部」。"/>}
                <Pages data={data} path={path} search={search} anchor="timeline"/>
            </section>
            <aside id="media" className="min-w-0 scroll-mt-24 lg:border-l lg:border-zinc-200 lg:pl-6 dark:border-zinc-800">
                <div className="flex items-baseline justify-between gap-2">
                    <h2 className="text-lg font-semibold">頻道比較</h2>
                    <a className={ui.link+" text-sm lg:hidden"} href="#timeline">回到時間線 ↑</a>
                </div>
                <p className={minor+" mt-1 mb-2"}>點選頻道篩選時間線。{toneTotal(data.tones) > 0 && "語氣分布僅計入已分析的標題。"}</p>
                <ul className={divided}>{data.media.slice(0,8).map(row)}</ul>
                {data.media.length > 8 && <details open={data.media.slice(8).some(channel => channel === selectedMedia)}>
                    <summary className={ui.link+" cursor-pointer py-3 text-sm"}>其餘 {count(data.media.length - 8)} 個頻道</summary>
                    <ul className={divided}>{data.media.slice(8).map(row)}</ul>
                </details>}
            </aside>
        </div>
    </>;
}

export function PeopleView({data, meta, search}: {data: PeopleReport | PersonReport; meta: ReportMeta; search: Search}) {
    const profile = "name" in data;
    const path = profile ? personPath(data.name) : "/people";
    return <div className="min-w-0 [overflow-wrap:anywhere]">
        {profile && <nav aria-label="人物動向導覽" className="mb-2 flex flex-wrap items-center justify-between gap-x-3 text-sm">
            <Link href={"/people"+queryString(rangeOf(data.coverage))} prefetch={false} className={ui.link+" py-2"}>← 人物動向</Link>
            {data.events > 0 && <div className="flex gap-3 lg:hidden">
                <a className={ui.link+" py-2"} href="#timeline">事件時間線 ↓</a>
                <a className={ui.link+" py-2"} href="#media">頻道比較 ↓</a>
            </div>}
        </nav>}
        <Heading title={profile ? data.name : "人物動向"} meta={meta}
            lead={profile ? "跨頻道事件時間線" : "追蹤人物曝光與報導語氣"}/>
        <DataNotice meta={meta}/>
        <RangePicker path={path} search={search} days={data.coverage.days} date={data.coverage.to}/>
        <Coverage coverage={data.coverage}/>
        {profile ? <PersonDetail data={data} search={search}/> : <Discovery data={data} search={search}/>}
        <ReportMethod path={path} meta={meta} notes={notes}/>
    </div>;
}
