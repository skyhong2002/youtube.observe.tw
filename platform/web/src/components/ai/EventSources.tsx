import Link from "next/link";
import {channelEventHref} from "../../../../shared/channel-event-link";
import {ChannelAvatar} from "@/components/ChannelAvatar";
import {SectionHeading} from "@/components/ReportUI";
import {CitationCount} from "@/components/ai/CitationCount";
import {citationTally,sourceVideos,type SourceVideo} from "@/lib/ai-topic-sources";
import type {AiEventData} from "@/lib/api";
import {count,dateTime,shortDateTime} from "@/lib/format";
import {reportStyle as ui} from "@/lib/report-styles";

const EVENT_LIMIT=6,VIDEO_LIMIT=3;
const more="cursor-pointer py-2 text-sm font-medium text-brand-700 dark:text-brand-400";
const STATES={unmatched:"未核對到同頻道影片",invalid:"影片編號格式無效"} as const;
/** The stored publication time, or that there is none; never a guess from the report's own date. */
export function Published({at}:{at:string|null}){
    return at?<time dateTime={at} title={`${dateTime(at)}（台北時間）`}>發布 {shortDateTime(at)}</time>:<>發布時間未收錄</>;
}
function Videos({videos}:{videos:SourceVideo[]}){
    return <ul className="space-y-1">{videos.map(v=><li className="text-sm leading-relaxed wrap-anywhere" key={v.videoId}>
        {v.state==="verified"?<Link className={ui.link+" inline-block py-1"} href={`/videos/${encodeURIComponent(v.videoId)}`} prefetch={false}>{v.title}</Link>
            :<span className="text-zinc-600 dark:text-zinc-400"><code>{v.videoId}</code>（{STATES[v.state]}）</span>}
        <span className="ml-2 text-xs tabular-nums text-zinc-600 dark:text-zinc-400">
            {v.state==="verified"&&<>{v.title===v.videoId&&"標題未收錄，以影片編號代替 · "}<Published at={v.publishedAt}/></>}
            {v.state==="unmatched"&&"標題與發布時間無法取得"}
            {v.repeated&&`${v.state==="invalid"?"":" · "}多則事件重複引用`}
        </span>
    </li>)}</ul>;
}

/** Channel → its event → the cited videos by title, for the daily topic behind an event page.
 * Uses only the stored daily grouping; a page without one says so instead of guessing. */
export function EventSources({data,wallHref}:{data:Pick<AiEventData,"topics"|"videos"|"dailyId">;wallHref?:string}){
    const evidence=data.topics.flatMap(topic=>topic.evidence.map(e=>({...e,topic}))),unresolved=data.topics.flatMap(t=>t.unresolvedReferences);
    const wall=wallHref&&<Link className={ui.link+" inline-flex min-h-11 items-center text-sm"} href={wallHref} prefetch={false}>用影片牆核對全部來源 →</Link>;
    if(!evidence.length&&!unresolved.length)return <section aria-label="報導頻道與來源影片"><SectionHeading title="報導頻道與來源影片"/>
        <p className={ui.note}>目前沒有可對應的每日分組，無法逐一列出頻道與影片。</p>{wall}
    </section>;
    const videos=sourceVideos(evidence,data.videos),channels=new Set(evidence.map(e=>e.channelId)).size;
    const rows=evidence.map((e,i)=>{
        const list=videos[i]!,withheld=e.withheldVideoReferenceCount??0;
        const href=channelEventHref({channelId:e.channelId,pk:e.source.id,event:e.event,item:e.source.itemIndex,topic:e.topic.id,
            snapshot:e.source.snapshotRunId?{dailyId:data.dailyId,runId:e.source.snapshotRunId}:undefined});
        return <li className="grid gap-x-6 gap-y-1 py-3 md:grid-cols-[minmax(12rem,34%)_minmax(0,1fr)]" key={`${e.source.id}-${i}`}>
            <div className="min-w-0 text-sm leading-relaxed">
                <p className="flex min-w-0 items-center gap-2 font-semibold"><ChannelAvatar className="shrink-0" avatar={e.channelAvatar} title={e.channelTitle} size={22}/><span className="min-w-0 wrap-anywhere">{e.channelTitle}</span></p>
                {e.source.id>0&&e.channelId>0?<Link className={ui.link+" inline-block py-1 wrap-anywhere"} href={href} prefetch={false}>{e.event}<span className="sr-only">，查看頻道事件</span> →</Link>:<p className="py-1">{e.event}</p>}
            </div>
            <div className="min-w-0">
                {withheld>0?<p className="text-sm text-zinc-600 dark:text-zinc-400">{count(withheld)} 次引用，影片清單超過讀取上限。</p>
                    :list.length?<><Videos videos={list.slice(0,VIDEO_LIMIT)}/>{list.length>VIDEO_LIMIT&&<details><summary className={more}>其餘 {count(list.length-VIDEO_LIMIT)} 支影片</summary><Videos videos={list.slice(VIDEO_LIMIT)}/></details>}</>
                    :<p className="text-sm text-zinc-600 dark:text-zinc-400">這則事件沒有附上影片。</p>}
            </div>
        </li>;
    });
    const list="divide-y divide-zinc-200 dark:divide-zinc-800";
    return <section aria-label="報導頻道與來源影片">
        <SectionHeading title="報導頻道與來源影片"/>
        <div className={ui.panel}>
            <p className="text-sm leading-relaxed tabular-nums text-zinc-600 dark:text-zinc-400">{count(channels)} 個頻道 · {count(evidence.length)} 則事件 · <CitationCount tally={citationTally(evidence)}/>。取自每日彙整，分組由 AI 產生，未經人工查證。影片標題與發布時間取自本站目前收錄的資料，時間為台北時間。</p>
            <ul className={list+" mt-1"}>{rows.slice(0,EVENT_LIMIT)}</ul>
            {rows.length>EVENT_LIMIT&&<details className="border-t border-zinc-200 dark:border-zinc-800"><summary className={more}>其餘 {count(rows.length-EVENT_LIMIT)} 則頻道事件</summary><ul className={list}>{rows.slice(EVENT_LIMIT)}</ul></details>}
            {unresolved.length>0&&<div className="border-t border-zinc-200 pt-2 text-sm leading-relaxed text-zinc-600 dark:border-zinc-800 dark:text-zinc-400"><p>{count(unresolved.length)} 則來源尚未核對，無法追溯影片：</p><ul className="list-disc pl-5">{unresolved.map((r,i)=><li key={i}>{r.channelTitle} · {r.event}</li>)}</ul></div>}
            {wall}
        </div>
    </section>;
}
