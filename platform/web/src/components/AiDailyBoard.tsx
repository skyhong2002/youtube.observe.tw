import Link from "next/link";
import {personLabel} from "../../../shared/people";
import {channelEventHref} from "../../../shared/channel-event-link";
import SectionTabs from "@/components/SectionTabs";
import TabRowScroll from "@/components/TabRowScroll";
import {ChannelAvatar} from "@/components/ChannelAvatar";

import {YouTubeFacade} from "@/components/ai/YouTubeFacade";
import {reportLinkPrefetch} from "@/lib/report-contract";
import {reportStyle as ui} from "@/lib/report-styles";
import {count} from "@/lib/format";
import {promptHref} from "@/lib/ai-day-prompt-preview";
import {eventTabs} from "@/lib/report-navigation";
import {channelCoverage,channelsNotCited,topicTally,type ChannelCoverage} from "@/lib/ai-topic-sources";
import {CitationCount} from "@/components/ai/CitationCount";
import {AdoptedSources,DailyCitationScope} from "@/components/ai/DailyCitationScope";
import {DayTopicIndex} from "@/components/ai/DayTopicIndex";
import {AiDateEmpty,DateJump} from "@/components/ai/AiDateControls";
import {dayHref} from "@/lib/ai-date-evidence";
import {shiftDate,taipeiToday} from "@/lib/ai-hours-board";
import type {AiDaysData,TopicRow} from "@/lib/api";

/** /ai/days: date and condition switchers, the source and its limits, an index of the day's topics
 * with a channel comparison, then numbered topics with per-channel events, a summary box and up
 * to three representative videos. The day's counts open from the source line. */
/** Method-block notes for /ai/days; the order itself is computed by the API (rankByNetworks). */
export const AI_DAILY_NETWORK_NOTES = [
    "排序：同一媒體集團的多個頻道（例如三立的 LIVE 新聞、iNEWS、新聞網）只算一家。至少兩個媒體集團都報導的議題排在前面，再依「影片數 + 3 × 媒體集團數」排序。",
    "媒體集團：依頻道分類中的集團標籤（旺中、TVBS、三立、中央社⋯）判斷；沒有集團標籤的頻道自成一家。無法對應到頻道的報導不計入集團數。",
] as const;
export const AI_DAILY_CONDITIONS =[["all","全部"],["green","泛綠"],["blue","泛藍"],["neutral","較無偏"],["finance","財經"],["world","世界"]] as const;
export function aiDailyTitle(date:string|null,condition:string){
    if(!date)return "主要事件與各媒體報導";
    return ({green:`泛綠媒體在 ${date} 主要報導`,blue:`泛藍媒體在 ${date} 主要報導`,neutral:`較無偏媒體在 ${date} 主要報導`,world:`${date} 國際新聞報導`,finance:`${date} 財經新聞報導`} as Record<string,string>)[condition]??`${date} 主要事件與各媒體報導`;
}
export {dayHref};
const conditionLabel=(key:string)=>AI_DAILY_CONDITIONS.find(([k])=>k===key)?.[1]??key;

/** Topic chips read at 13px: the counts are compared across topics, not glanced at. */
const chip=ui.tag.replace('text-xs','text-[13px]');
function Counts({rows,people=false,date}:{rows:{term:string;count:number}[];people?:boolean;date?:string|null}){
    if(!rows.length)return <span className="text-zinc-600 dark:text-zinc-400">無</span>;
    return <span className="flex flex-wrap gap-1.5">{rows.map(r=>{const body=<>{r.term}<span className="ml-1 tabular-nums text-zinc-600 dark:text-zinc-400">{count(r.count)} 則</span></>;
        if(people&&!personLabel(r.term))return <span key={r.term} className={chip}>{body}</span>;
        const term=encodeURIComponent(r.term);
        return <Link key={r.term} prefetch={false} className={chip+" min-h-8 items-center hover:bg-zinc-200 dark:hover:bg-zinc-700"} href={people?`/people/${term}${date?"?date="+date:""}`:`/keywords/${term}/videos`}>{body}</Link>;})}</span>;
}
/** Zero sides are greyed so the topics where a camp, angle or party view does appear stand out. */
function Side({side:[label,n]}:{side:[string,number]}){return <span className={"whitespace-nowrap"+(n?"":" text-zinc-600 dark:text-zinc-400")}>{label} {count(n)} 次</span>;}
function Pair({a,b}:{a:[string,number];b:[string,number]}){
    return <span className="tabular-nums"><Side side={a}/><span className="mx-2 text-zinc-600 dark:text-zinc-400">/</span><Side side={b}/></span>;
}
const EMPTY_SUMMARY:NonNullable<TopicRow["summary"]>={keywords:[],people:[],party:{green:0,blue:0},angle:{taiwan:0,china:0},camp:{dpp:0,kmt:0},videos:[]};
/** The day's other cited channels, so an absence is visible without being read as "did not report". */
function NotCited({channels}:{channels:ChannelCoverage[]}){
    if(!channels.length)return null;
    return <details className="mt-1 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
        <summary className="cursor-pointer py-2">其他議題有引用、這裡沒列的 {count(channels.length)} 個頻道</summary>
        <p className="wrap-anywhere">{channels.map(c=>c.title).join("、")}</p>
        <p className="mt-1">沒列出只代表摘要未引用，不代表該頻道沒有報導。</p>
    </details>;
}
function Topic({topic,index,condition,date,coverage}:{topic:TopicRow;index:number;condition:string;date:string|null;coverage:ChannelCoverage[]}){
    const [analysis,history,,wall]=topic.grouping?[]:eventTabs(`/ai/days/${topic.dailyId}/events`,{event:topic.title});
    const tally=topicTally(topic),partial=topic.unresolvedReferences.length>0;
    const s=topic.summary??EMPTY_SUMMARY,href=`/ai/days/${topic.dailyId}/events?event=${encodeURIComponent(topic.title)}`;
    const networks=[typeof topic.networkCount==="number"?`${count(topic.networkCount)} 個`:"",topic.networks?.join("、")].filter(Boolean).join(" · ");
    const rows:[string,React.ReactNode][]=[
        ...(networks?[["媒體集團",networks] as [string,React.ReactNode]]:[]),
        ["關鍵字",<Counts rows={s.keywords} key="k"/>],
        ["人物",<Counts rows={s.people} people date={date} key="p"/>],
        // A camp, angle or party row where both sides are 0 says nothing about this topic; it is left out.
        ...(s.party.green||s.party.blue?[["媒體陣營",<Pair a={["泛綠媒體",s.party.green]} b={["泛藍媒體",s.party.blue]} key="g"/>] as [string,React.ReactNode]]:[]),
        ...(s.angle.taiwan||s.angle.china?[["報導角度",<Pair a={["台灣角度",s.angle.taiwan]} b={["中國角度",s.angle.china]} key="a"/>] as [string,React.ReactNode]]:[]),
        ...(s.camp.dpp||s.camp.kmt?[["政黨觀點",<Pair a={["泛綠觀點",s.camp.dpp]} b={["泛藍觀點",s.camp.kmt]} key="c"/>] as [string,React.ReactNode]]:[]),
    ];
    return <article className={ui.panel+" scroll-mt-20"} id={`topic-${topic.id}`}>
        <h2 className="flex gap-2 text-lg font-semibold leading-snug">
            <span className="shrink-0 tabular-nums text-zinc-600 dark:text-zinc-400">{index+1}.</span>
            {topic.grouping?<span>{topic.title}</span>:<Link className="hover:text-brand-700 hover:underline dark:hover:text-brand-400" href={href} prefetch={reportLinkPrefetch(href)}>{topic.title}</Link>}
        </h2>
        <p className="mt-1 text-sm leading-relaxed tabular-nums text-zinc-800 dark:text-zinc-200">
            {partial||tally.distinct===null
                ?<><span className="whitespace-nowrap">本議題{partial?"列出":"採用"} {count(topic.channelCount)} 個頻道，</span>{partial&&"可追溯部分"}共 <CitationCount tally={tally}/>。</>
                :<>本議題採用 <span className="whitespace-nowrap">{count(topic.channelCount)} 個頻道</span>、<span className="whitespace-nowrap">{count(tally.distinct)} 支影片</span><span className="whitespace-nowrap">（共 {count(tally.references)} 次影片引用）</span>{tally.invalid>0&&<span className="whitespace-nowrap"> · {count(tally.invalid)} 個編號無效</span>}。</>}
        </p>
        <ul aria-label="各頻道事件" className="mt-3 divide-y divide-zinc-200 text-sm leading-relaxed dark:divide-zinc-800">
            {topic.evidence.map((e,i)=>{
                const withheld=e.withheldVideoReferenceCount??0,linked=e.source.id>0&&e.channelId>0;
                const cited=e.videoIds.length?`${count(e.videoIds.length)} 支影片`:withheld?`${count(withheld)} 次引用`:"";
                const href=channelEventHref({
                    channelId:e.channelId,pk:e.source.id,event:e.event,item:e.source.itemIndex,topic:topic.id,condition,
                    snapshot:e.source.snapshotRunId?{dailyId:topic.dailyId,runId:e.source.snapshotRunId}:undefined
                });
                const row=<>
                    <span className="flex min-w-0 items-center gap-2 font-semibold">
                        <ChannelAvatar className="shrink-0" avatar={e.channelAvatar} title={e.channelTitle} size={22}/>
                        <span className="wrap-anywhere">{e.channelTitle}</span>
                    </span>
                    <span className="col-span-full row-start-2 min-w-0 pl-[30px] wrap-anywhere text-zinc-700 sm:col-span-1 sm:col-start-2 sm:row-start-1 sm:pl-0 dark:text-zinc-300">{e.event}</span>
                    <span className={"col-start-2 row-start-1 self-center whitespace-nowrap tabular-nums sm:col-start-3 "+(linked?"font-medium text-brand-700 dark:text-brand-400":"text-xs text-zinc-600 dark:text-zinc-400")}>{linked?`看事件${cited&&`與 ${cited}`}`:cited}</span>
                </>;
                const layout="grid min-h-11 grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-2 gap-y-1 py-2 sm:grid-cols-[minmax(9rem,24%)_minmax(0,1fr)_auto_auto] sm:gap-x-4";
                return <li key={`${e.source.id}-${i}`}>
                    {linked?
                        <Link className={layout+" -mx-2 rounded-lg px-2 hover:bg-zinc-50 hover:text-brand-700 focus-visible:outline-2 focus-visible:outline-brand-600 dark:hover:bg-zinc-800 dark:hover:text-brand-400"} href={href} prefetch={false}>
                            {row}
                            <svg aria-hidden="true" className="col-start-3 row-start-1 text-brand-700 sm:col-start-4 dark:text-brand-400" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75"><path d="m6 3 5 5-5 5"/></svg>
                        </Link>:<div className={layout}>{row}</div>}
                </li>;
            })}
            {topic.unresolvedReferences.map((r,i)=><li className="py-2" key={`u-${i}`}><span className="font-medium"><ChannelAvatar className="mr-2" title={r.channelTitle} size={22}/>{r.channelTitle}</span><span className="mx-1.5 text-zinc-600 dark:text-zinc-400">→</span>{r.event} <span className="text-xs text-zinc-600 dark:text-zinc-400">來源尚未核對，無法追溯影片</span></li>)}
        </ul>
        <NotCited channels={channelsNotCited(topic,coverage)}/>
        {/* One way to the evidence; the topic's other pages are named after it, as in its own tabs. */}
        {wall&&<p className="mt-1 flex flex-wrap items-center gap-x-4 text-sm">
            <Link className={ui.link+" inline-flex min-h-11 items-center font-medium"} href={wall.href} prefetch={false}>{partial?"核對可追溯的來源影片":"核對全部來源影片"}<span className="sr-only">：{topic.title}</span></Link>
            <span className="inline-flex flex-wrap items-center gap-x-3 text-[13px] text-zinc-600 dark:text-zinc-400">本議題另有
                {[analysis,history].map(t=>t&&<Link className="inline-flex min-h-11 items-center underline underline-offset-4 hover:text-brand-700 dark:hover:text-brand-400" href={t.href} prefetch={false} key={t.href}>{t.label}<span className="sr-only">：{topic.title}</span></Link>)}</span>
        </p>}
        <div className="mt-2 rounded-lg bg-zinc-50 p-3 text-sm dark:bg-zinc-950/60">
            <dl className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 gap-y-2">
                {rows.map(([label,value])=><div className="contents" key={label}><dt className="pt-0.5 text-[13px] text-zinc-600 dark:text-zinc-400">{label}</dt><dd className="min-w-0">{value}</dd></div>)}
            </dl>
            {/* Phones swipe the representative videos sideways instead of stacking three players per topic. */}
            {s.videos.length>1&&<p className="mb-0 mt-3 text-xs text-zinc-600 sm:hidden dark:text-zinc-400" aria-hidden="true">代表影片 {s.videos.length} 支，左右滑動看全部</p>}
            {s.videos.length>0&&<div className={`scroll-fade -mx-3 ${s.videos.length>1?"mt-1.5":"mt-3"} flex snap-x scroll-px-3 gap-3 overflow-x-auto px-3 pb-1 sm:mx-0 sm:mt-3 sm:grid sm:grid-cols-3 lg:grid-cols-[repeat(3,minmax(0,15rem))] sm:overflow-visible sm:px-0 sm:pb-0 sm:[mask-image:none]`} aria-label="代表影片">
                {s.videos.map(v=><figure className="relative w-[78%] min-w-0 shrink-0 snap-start sm:w-auto" key={v.videoId}>
                    <YouTubeFacade videoId={v.videoId} title={`${v.channelTitle} - ${v.event}`}/>
                    <figcaption className="mt-1 line-clamp-2 text-xs leading-snug text-zinc-600 dark:text-zinc-400"><a className="hover:underline" href={`https://www.youtube.com/watch?v=${v.videoId}`} target="_blank" rel="noopener noreferrer" title={`${v.channelTitle} · ${v.event}`}><span className="font-medium text-zinc-700 dark:text-zinc-300"><ChannelAvatar className="mr-1" avatar={v.channelAvatar} title={v.channelTitle} size={16}/>{v.channelTitle}</span> · {v.event}<span className="sr-only">（另開視窗）</span></a></figcaption>
                </figure>)}
                <TabRowScroll/>
            </div>}
        </div>
    </article>;
}
function DailySource({data}: {data: AiDaysData}) {
    const stored = data.source === "daily-cache";
    const source = !stored ? "取自目前已發布的頻道摘要。"
        : data.lineage?.state === "immutable-snapshot" ? "頻道統計取自生成當時的摘要快照。"
        : data.lineage?.state === "snapshot-unavailable" ? "生成時的來源快照無法讀取。"
        : "按當時的頻道名單核對目前可讀的摘要。";
    return <p className="text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
        <strong className="text-zinc-800 dark:text-zinc-200">{stored ? "已存彙整" : "重新分組"}</strong> · {source}
        {stored ? "議題由 AI 分組，未經人工查證。" : "議題依共同詞彙分組，沒有議題分析頁，請從各頻道事件核對影片。"}
    </p>;
}

export function AiDailyBoard({data,dated,type}:{data:AiDaysData;dated:boolean;type?:string}){
    const condition=data.condition||"all",anchor=data.date??taipeiToday(),prev=shiftDate(anchor,-1),next=shiftDate(anchor,1),stats=data.sourceStats;
    const readChannels=stats?.channels??data.sourceChannels,missing=data.channels-readChannels;
    // One topic needs neither an index nor a comparison: its card already lists every channel.
    const indexed=data.rows.length>1,coverage=indexed?channelCoverage(data.rows):[];
    const preview=data.date&&data.source!=="none"&&AI_DAILY_CONDITIONS.some(([key])=>key===condition)?promptHref(data.date,condition):null;
    // The stored record id and data type are kept for support as a tooltip, not as reader-facing copy.
    const record=data.dailyId?`紀錄 #${data.dailyId}${data.dataType?` · 資料類型 ${data.dataType}`:""}`:"由頻道摘要重新分組";
    const latestHref=(key:string)=>{
        const params=new URLSearchParams();
        if(key!=="all")params.set("condition",key);
        if(type)params.set("type",type);
        return "/ai/days"+(params.size?"?"+params:"");
    };
    // Switching the condition compares the same day, also when it was opened as the newest one or by ?date=.
    const conditionHref=(key:string)=>data.date?dayHref(data.date,key,type):latestHref(key);
    return <div className="space-y-2 sm:space-y-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <DateJump action="/ai/days" date={data.date} keep={{type,condition:condition==="all"?undefined:condition}}
                previous={{href:dayHref(prev,condition,type),label:prev}}
                next={next<=taipeiToday()?{href:dayHref(next,condition,type),label:next}:undefined}>
                {type&&<span className="wrap-anywhere text-sm">資料類型 {type}</span>}
                {dated&&<Link className={ui.link+" inline-flex min-h-11 items-center"} href={latestHref(condition)} prefetch={false}>回到最新</Link>}
            </DateJump>
            <SectionTabs label="條件" tabs={AI_DAILY_CONDITIONS.map(([key,label])=>({href:conditionHref(key),label,current:condition===key}))}/>
        </div>
        {data.source!=="none"&&<div className="text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
            <DailySource data={data}/>
            {missing>0&&<p className="font-medium text-amber-800 dark:text-amber-300">名單中有 {count(missing)} 個頻道的摘要未讀到，來源統計可能不完整。</p>}
            <details>
                <summary className="min-h-11 cursor-pointer py-2.5 font-medium">讀到 {count(readChannels)} / {count(data.channels)} 個頻道的摘要 · 看統計與計數方式</summary>
                {data.rows.length>0&&<p className="mb-2 text-zinc-800 dark:text-zinc-200"><AdoptedSources daily={data}/></p>}
                <DailyCitationScope daily={data} record={record} preview={preview&&<>
                    按目前資料重選。<Link prefetch={false} className={ui.link+" inline-flex min-h-11 items-center"} href={preview}>同日 AI 讀取資料 →</Link>
                </>}/>
                <ul className="mt-2 list-disc space-y-1 pl-5">
                    <li>{condition==="all"?"達門檻的事件有標題，且引用至少 2 支影片。":"事件有標題即可達門檻。"}</li>
                    <li>同一支影片被兩則事件引用，算 2 次、去重後 1 支。</li>
                    <li>達門檻與議題的引用數不能相加。</li>
                </ul>
                <details>
                    <summary className={"min-h-11 cursor-pointer py-2.5 font-medium "+ui.link}>其他計數規則</summary>
                    <ul className="list-disc space-y-1 pl-5">
                        <li>{condition!=="all"?"議題只計能對應到來源事件的引用。":data.lineage?.state==="immutable-snapshot"?"生成時的來源不含只列 1 支影片的事件。":"議題也可引用只列 1 支影片的事件。"}</li>
                        <li>各議題分開計算引用次數，跨議題可能重複引用。</li>
                        {data.rawVideoRows!==null&&<li>收錄影片包含議題沒有引用的影片。</li>}
                        {preview&&<li>模擬只採本站自動產生的最新單日摘要，每則事件須符合格式並引用至少 {condition==="all"?2:1} 支影片。「AI 讀取資料」頁列出各頻道未納入的原因。</li>}
                        <li>關鍵字與人物旁的「則」是提及該詞的頻道事件數。</li>
                        <li>影片按編號去重，編號格式有效也未必能播放。</li>
                    </ul>
                </details>
            </details>
        </div>}
        {data.rows.length?<div className={indexed?"grid min-w-0 gap-4 lg:grid-cols-[17rem_minmax(0,1fr)] lg:items-start lg:gap-6":""}>
            {indexed&&<DayTopicIndex topics={data.rows} coverage={coverage}/>}
            <div className="min-w-0 space-y-4">{data.rows.map((topic,index)=><Topic key={topic.id} topic={topic} index={index} condition={condition} date={data.date} coverage={indexed?coverage:[]}/>)}</div>
        </div>
            :<AiDateEmpty title={`${data.date?`${data.date} `:""}${condition==="all"?"":`「${conditionLabel(condition)}」條件`}還沒有整理好的跨頻道議題`}
                description="議題由 AI 讀過當天來源影片後整理；尚未產出不代表沒有公共討論。"
                query={{kind:"days",condition,date:data.date,type}} kept={condition==="all"?undefined:`「${conditionLabel(condition)}」條件`}>
                {condition!=="all"&&<Link className={ui.link} href={conditionHref("all")}>改看全部媒體</Link>}
                <Link className={ui.link} href={"/ai/periods"+(condition==="all"?"":`?condition=${encodeURIComponent(condition)}`)} prefetch={false}>用日期範圍查跨日議題</Link>
            </AiDateEmpty>}
    </div>;
}
