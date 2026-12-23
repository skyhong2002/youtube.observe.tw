import type {DefaultWindow} from "./default-window";
import {WindowNotice} from "./WindowNotice";
import Link from "next/link";
import {ChannelAvatar} from "../ChannelAvatar";
import {mediaTones, type PeopleCoverage, type PeopleReport, type PersonReport} from "../../../../shared/people";
import type {TagPicture} from "../../../../shared/tag-illustration";
import type {ReportMeta, Search} from "@/lib/api";
import {count, first} from "@/lib/format";
import {queryString} from "@/lib/query-string";
import {reportStyle as ui} from "@/lib/report-styles";
import {DataNotice, Empty, Heading} from "@/components/ReportUI";
import {ReportMethod} from "@/components/ReportMethod";
import {PeopleRanking} from "./PeopleRanking";
import {PersonAvatar} from "./PersonAvatar";
import {RangePicker, ToneBar, toneTotal} from "./ObservationControls";
import {ObservationEmpty} from "./ObservationEmpty";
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

function Coverage({coverage: c}: {coverage: PeopleCoverage}) {
    const partial = c.observedDays < c.days || c.withheldSources > 0 || c.unresolvedVideos > 0;
    // The empty state names the period itself. Keep only what it cannot explain.
    if (!c.observedDays) return c.withheldSources > 0 ? <p role="status" className="mt-3 text-sm text-amber-800 dark:text-amber-300">
        {count(c.withheldSources)} 筆分析尚未發布或無法讀取，暫不顯示。
    </p> : null;
    return <p role="status" className={"mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums max-sm:text-[13px] sm:mt-3 sm:gap-x-3 "+minor}>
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

function PersonDetail({data, search, window}: {data: PersonReport; search: Search; window?:DefaultWindow}) {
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
                    <span className="flex min-w-0 items-center gap-2 text-sm font-semibold group-hover:text-brand-700 group-hover:underline dark:group-hover:text-brand-400">
                        <ChannelAvatar avatar={channel.channelAvatar} title={channel.channelTitle} size={24}/>
                        <span>{channel.channelTitle}</span>
                    </span>
                    <span className="text-xs tabular-nums text-zinc-600 dark:text-zinc-400">{count(channel.events)} 則 · {count(channel.videos)} 支影片</span>
                </div>
                {toneTotal(data.tones) > 0 && <ToneBar tones={channel.tones} compact/>}
                {active && <span className={ui.link+" text-xs"}>清除此頻道篩選 ×</span>}
            </Link>
        </li>;
    };

    if (!data.events) return <ObservationEmpty checked={window?.checked} title="這段期間尚無相關事件" path={path} search={search}
        coverage={data.coverage} source={{kind: "person", name: data.name}}>
        {channelId && <Link prefetch={false} className={ui.link+" inline-flex min-h-11 items-center"} href={`/channels/${channelId}/ai/days`}>查閱頻道每日分析 →</Link>}
    </ObservationEmpty>;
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
                    <span>目前篩選 · {selectedMedia && <ChannelAvatar className="mr-1" avatar={selectedMedia.channelAvatar} title={selectedMedia.channelTitle} size={16}/>}
                        {[channelId && (selectedMedia?.channelTitle || "頻道 #"+channelId),tone].filter(Boolean).join(" · ")}</span>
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

export function PeopleView({data, meta, search, pictures, portrait, window}: {window?:DefaultWindow; data: PeopleReport | PersonReport; meta: ReportMeta; search: Search;
    pictures?: Map<string,string>; portrait?: TagPicture;
}) {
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
        <Heading title={profile ? <span className="flex items-center gap-3">
            <PersonAvatar name={data.name} src={portrait?.image ?? undefined} size={48}/>{data.name}
        </span> : "人物動向"} meta={meta}
            lead={<span className="max-sm:hidden">{profile ? "跨頻道事件時間線" : "追蹤人物曝光與報導語氣"}</span>}/>
        <DataNotice meta={meta}/>
        <WindowNotice path={path} coverage={data.coverage} original={window?.original}/>
        <RangePicker path={path} search={search} days={data.coverage.days} date={data.coverage.to}/>
        <Coverage coverage={data.coverage}/>
        {profile ? <PersonDetail data={data} search={search} window={window}/> : <section id="ranking" className="mt-2 scroll-mt-24 sm:mt-5">
            <PeopleRanking window={window} data={data} search={search} pictures={pictures}/>
            <Pages data={data} path={path} search={search} anchor="ranking"/>
        </section>}
        <ReportMethod path={path} meta={meta} notes={notes}>
            <p>人物頭貼取自<a className={ui.link} href="https://tag.observe.tw">新文易數</a>的同名關鍵字，同名人物可能共用圖片。
                {portrait?.attribution && <>
                    <a className={ui.link} href={portrait.attribution.pageUrl} rel="noreferrer">原圖來源</a>
                    {portrait.attribution.artist && " · "+portrait.attribution.artist}
                    {portrait.attribution.license && <> · {portrait.attribution.licenseUrl
                        ? <a className={ui.link} href={portrait.attribution.licenseUrl} rel="noreferrer">{portrait.attribution.license}</a>
                        : portrait.attribution.license}</>}
                </>}
            </p>
        </ReportMethod>
    </div>;
}
