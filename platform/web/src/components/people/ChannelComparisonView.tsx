import type {DefaultWindow} from "./default-window";
import {WindowNotice} from "./WindowNotice";
import Link from "next/link";
import {count, first} from "@/lib/format";
import {reportStyle as ui} from "@/lib/report-styles";
import {queryString} from "@/lib/query-string";
import type {ReportMeta, Search} from "@/lib/api";
import {familyTabs} from "@/lib/report-navigation";
import {DataNotice, Heading, Tabs} from "@/components/ReportUI";
import {ReportMethod} from "@/components/ReportMethod";
import type {ChannelComparison} from "../../../../shared/people";
import {RangePicker} from "./ObservationControls";
import {ObservationEmpty} from "./ObservationEmpty";
import {ChannelAvatar} from "../ChannelAvatar";

import {distributionColors as colors} from "./distribution-colors";
const minor = "text-sm text-zinc-600 dark:text-zinc-400";
const dimensions = [["camp", "政黨角度"], ["angle", "報導視角"]] as const;
const path = "/ai/aspects";
const notes = [
    "事實報導著重經過與數據。引述說法保留發言者立場，多方並陳呈現不同觀點。不涉及政黨和政治報導的中立分開計算。證據不足仍列無法判斷。",
    "部分舊資料依事件類別和摘要辨識災情、交通、案件等焦點，標明整理依據，原始判讀可在事件頁查閱。",
    "每則頻道事件依陣營與角度各計一次，分母包含中立、其他描述與無法判斷。同一新聞在不同頻道分開計算。",
    "只合併明確的同義標示。民進黨歸泛綠、國民黨歸泛藍、民眾黨歸泛白、中共歸泛紅。國別視角只計明確標示的台灣、中國、美國。自由文字與多重描述保留於事件原文。",
    "影片在同一分類內去重，跨分類可重複。事件分類取自標題彙整，無法直接推論每部影片或整個頻道的立場。",
];

export function ChannelComparisonView({data, meta, search, window}: {window?:DefaultWindow; data: ChannelComparison; meta: ReportMeta; search: Search}) {
    const {coverage: c, channels} = data;
    const dimension = first(search.by) === "angle" ? "angle" : "camp";
    const range = {date: c.to, days: String(c.days)};
    return <>
        <Heading title="頻道觀點比較" lead={channels.length ? count(channels.length)+" 個頻道" : "比較各頻道事件的政黨角度與報導視角"} meta={meta}/>
        <DataNotice meta={meta}/>
        <WindowNotice path={path} coverage={data.coverage} original={window?.original}/>
        <Tabs items={familyTabs("/ai/aspects", search, meta.coverage)} active="/ai/aspects"/>
        <div className="flex flex-wrap items-start justify-between gap-3">
            <RangePicker path={path} date={c.to} days={c.days} search={search}/>
            {channels.length > 0 && <Link href="/ai/aspects?history=1" prefetch={false} className={ui.link+" py-3 text-sm"}>歷史模型評分 →</Link>}
        </div>
        {channels.length > 0 && <p className={minor+" mt-3 tabular-nums"}>{c.from} 至 {c.to} · 已分析 {c.observedDays} / {c.days} 天</p>}
        {(c.withheldSources > 0 || c.unresolvedVideos > 0) &&
            <p className="mt-1 text-sm text-amber-800 dark:text-amber-300">暫不顯示 {count(c.withheldSources)} 筆分析，另有 {count(c.unresolvedVideos)} 筆影片引用待核對。</p>}
        {channels.length > 0 && <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 pb-2 dark:border-zinc-800">
            <h2 className="font-semibold">各頻道事件占比</h2>
            <nav aria-label="比較面向" className="flex gap-1 text-sm">{dimensions.map(([key, label]) =>
                <Link key={key} href={path+queryString({...range, by:key})} prefetch={false}
                    className={"rounded-md px-3 py-2.5 "+(key===dimension?"bg-brand-50 font-semibold text-brand-800 dark:bg-brand-950 dark:text-brand-300":minor+" hover:underline")}
                    aria-current={key===dimension?"page":undefined}>{label}</Link>)}</nav>
        </div>}
        {channels.length > 0 && <p className={minor+" my-3"}>點選分類可核對事件與影片。全部無法判斷時不列占比，其餘以頻道全部事件為分母。</p>}
        {!channels.length ? <ObservationEmpty checked={window?.checked} title="這段期間沒有可比較的頻道事件" path={path} search={search} coverage={c} source={{kind: "comparison"}}>
            <Link href="/ai/aspects?history=1" prefetch={false} className={ui.link+" inline-flex min-h-11 items-center"}>歷史模型評分 →</Link>
            <p className="text-[13px] leading-relaxed text-zinc-600 dark:text-zinc-400">歷史評分是舊模型對整個頻道的描述，不分期間，不能與逐則事件的占比直接比較。</p>
        </ObservationEmpty> :
        <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {channels.map(channel => {
                const base = `/channels/${channel.channelId}/insights`;
                const rows = [...(dimension==="camp"?channel.camps:channel.angles)]
                    .sort((a,b) => Object.keys(colors).indexOf(a.label)-Object.keys(colors).indexOf(b.label));
                const noEvidence=rows.length>0 && rows.every(row=>row.label==="無法判斷");
                return <li key={channel.channelId} className="grid items-start gap-3 py-5 sm:grid-cols-[minmax(10rem,25%)_minmax(0,1fr)] sm:gap-6">
                    <div className="flex flex-wrap items-center justify-between gap-1 sm:block">
                        <Link href={base+queryString(range)} className="inline-flex min-w-0 items-center gap-2 font-semibold wrap-anywhere hover:underline" prefetch={false}>
                            <ChannelAvatar avatar={channel.channelAvatar} title={channel.channelTitle} size={28}/>
                            <span>{channel.channelTitle}</span>
                        </Link>
                        <p className={minor+" tabular-nums sm:mt-1"}>{count(channel.events)} 則事件 · {count(channel.videos)} 支影片</p>
                    </div>
                    {noEvidence ? <div className="flex flex-wrap items-center justify-between gap-x-4 text-sm">
                        <span>{count(channel.events)} 則事件均無足夠依據，無法判斷{dimension==="camp"?"政黨角度":"報導視角"}。</span>
                        <Link className={ui.link+" inline-flex min-h-11 items-center"} prefetch={false}
                            href={base+queryString({...range,[dimension]:"無法判斷"})+"#channel-events"}
                            aria-label={channel.channelTitle+"，核對無法判斷的事件與影片"}>核對事件與影片 →</Link>
                    </div> : <div>
                        <div aria-hidden="true" className="flex h-3 overflow-hidden rounded-full">
                            {rows.map(row => <span key={row.label} className={colors[row.label]} style={{flex:row.events}}/>)}
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-x-4 text-sm tabular-nums">
                            {rows.map(row => <Link key={row.label} prefetch={false}
                                className="inline-flex min-h-10 items-center gap-1.5 rounded-sm underline decoration-zinc-300 underline-offset-4 hover:decoration-brand-600 dark:decoration-zinc-600"
                                aria-label={`${channel.channelTitle}，${row.label} ${row.events} 則事件，引用 ${row.videos} 支影片`}
                                href={base+queryString({...range,[dimension]:row.label})+"#channel-events"}>
                                <span className={"size-2 rounded-full "+colors[row.label]}/>{row.label} {count(row.events)}
                                <span className={minor}>{(row.events*100/channel.events).toFixed(1)}%</span>
                            </Link>)}
                        </div>
                    </div>}
                </li>;
            })}
        </ul>}
        <ReportMethod path={path} meta={meta} notes={notes}/>
    </>;
}
