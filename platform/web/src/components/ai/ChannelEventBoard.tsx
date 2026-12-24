import {Published} from "./EventSources";
import {AnalysisTitle} from "./AnalysisTitle";
import Link from "next/link";
import {eventPerspective} from "../../../../shared/ai-perspective";
import {ChannelAvatar} from "../ChannelAvatar";
import {personLabel} from "../../../../shared/people";
import type {ChannelEventDetail} from "../../../../shared/channel-event-link";
import type {ReportMeta,Search} from "@/lib/api";
import {count} from "@/lib/format";
import type {ReportData} from "@/lib/report-contract";
import {familyTabs} from "@/lib/report-navigation";
import {reportStyle as ui} from "@/lib/report-styles";
import {DataNotice,Empty,Heading,Tabs} from "@/components/ReportUI";
import {ReportMethod} from "@/components/ReportMethod";
import {ToneDot} from "../people/ObservationControls";
import {YouTubeFacade} from "./YouTubeFacade";
import {DateJump} from "./AiDateControls";

const termStyle=ui.tag+" min-h-10 items-center wrap-anywhere text-sm hover:bg-zinc-200 dark:hover:bg-zinc-700";
function Terms({terms,date}:{terms:string[];date?:string}){
    return <span className="flex flex-wrap gap-1.5">{terms.map(name=>
        date&&!personLabel(name)?<span key={name} className={ui.tag}>{name}</span>:
        <Link key={name} href={date?`/people/${encodeURIComponent(name)}?date=${date}`:`/keywords/${encodeURIComponent(name)}/videos`} prefetch={false} className={termStyle} aria-label={date?name+"，查看人物動向":undefined}>{name}{date&&<span className="ml-1 text-brand-700 dark:text-brand-400" aria-hidden="true">→</span>}</Link>
    )}</span>;
}
function dailyHref(date:string,search:Search){
    const condition=typeof search.condition==="string"&&/^[a-zA-Z0-9_-]{1,40}$/.test(search.condition)&&search.condition!=="all"?"/"+search.condition:"";
    const report=typeof search.daily==="string"&&/^[1-9]\d*$/.test(search.daily)?"?pk="+search.daily:"";
    const topic=typeof search.topic==="string"&&/^[a-zA-Z0-9_:-]{1,100}$/.test(search.topic)?"#topic-"+search.topic:"";
    return `/ai/days/${date}${condition}${report}${topic}`;
}

export function ChannelEventBoard({data,meta,path,search}:{
    data:ReportData & {channelEvent?:ChannelEventDetail};meta:ReportMeta;path:string;search:Search;
}){
    const event=data.channelEvent;
    if(!event)return <><Empty title="找不到這則頻道事件" description="來源可能已更新，請重新選擇頻道事件。"/><Link className={ui.link} href={path}>查看頻道每日分析 →</Link></>;
    const {date,title,description,people,keywords,places,category,videos,related}=event;
    const {angle,camp,focus,derived}=eventPerspective(event);
    const available=videos.filter(v=>v.title!==null);
    const unavailable=videos.filter(v=>v.title===null);
    const recorded=available.filter(v=>v.analysisTitle).length;
    const fields=[
        {label:"報導焦點",value:focus},
        {label:"報導角度",value:angle},
        {label:"陣營描述",value:camp},
        {label:"表態標題",value:camp===event.camp && event.campEvidence},
        {label:"人物",value:people.length>0&&<Terms terms={people} date={date}/>},
        {label:"關鍵字",value:keywords.length>0&&<Terms terms={keywords}/>},
        {label:"地點",value:places.join("、")}
    ].filter(f=>f.value);
    return <>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 text-sm">
            <Link className={ui.link+" inline-flex min-h-11 items-center"} href={dailyHref(date,search)}>← {date} 每日議題</Link>
            <Link className={ui.link+" inline-flex min-h-11 items-center"} href={`${path}?date=${date}`}>頻道當日全部事件 →</Link>
        </div>
        <Heading title={title} lead={<><ChannelAvatar avatar={event.channelAvatar} title={event.channelTitle} size={20} className="mr-1.5"/>{event.channelTitle} · {date}{category&&` · ${category}`}{available.length>0&&<> · <a className={ui.link+" inline-block whitespace-nowrap py-1"} href="#event-videos">看 {count(available.length)} 支影片 ↓</a></>}</>} meta={meta}/>
        <DataNotice meta={meta}/>
        <Tabs items={familyTabs(path,{date},meta.coverage)} active={path}/>
        <div className="grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,30%)]">
            <div className="min-w-0">
                <section aria-label="頻道事件摘要" className="space-y-4">
                    {description&&<p className="border-l-[3px] border-brand-600 pl-4 text-base leading-7 wrap-anywhere">{description}</p>}
                    {derived && <details className="text-xs text-zinc-600 dark:text-zinc-400">
                        <summary className="cursor-pointer py-2">{event.campEvidence === "" ? "標題未明確表態" : "依事件分類與摘要整理"}，查看原始判讀</summary>
                        <p>報導角度 · {event.angle}　陣營描述 · {event.camp}</p>
                    </details>}
                    {fields.length>0&&<dl className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-4 gap-y-2 text-sm leading-6">
                        {fields.map(f=><div className="contents" key={f.label}>
                            <dt className="text-zinc-600 dark:text-zinc-400">{f.label}</dt>
                            <dd className="min-w-0 wrap-anywhere">{f.value}</dd>
                        </div>)}
                    </dl>}
                    <p className="text-[13px] leading-relaxed text-zinc-600 dark:text-zinc-400">
                        AI 依影片標題整理，僅反映這則事件的報導方式。{event.snapshot&&"此處保留每日議題彙整時的版本。"}
                    </p>
                </section>
                <section id="event-videos" tabIndex={-1} className="mt-6 scroll-mt-24 border-t border-zinc-200 pt-4 dark:border-zinc-800">
                    <h2 className="mb-3 text-base font-semibold">引用影片 <span className="ml-1 text-sm font-normal tabular-nums text-zinc-600 dark:text-zinc-400">{count(videos.length+event.invalidReferences)} 筆引用 · 可核對 {count(available.length)} 支</span></h2>
                    {available.length>0&&<p className="-mt-1 mb-3 text-[13px] leading-relaxed text-zinc-600 dark:text-zinc-400">影片標題與發布時間取自本站目前收錄的資料，時間為台北時間。{recorded===available.length?"當時標題取自 AI 分析時讀取的紀錄。":"標明「未保存」的影片，標題可能與 AI 分析時不同。"}</p>}
                    {available.length>0&&<ul className={"grid gap-x-4 gap-y-5 "+(available.length>1?"sm:grid-cols-2":"max-w-xl")}>
                        {available.map(({videoId,title,publishedAt,analysisTitle})=><li key={videoId} className="min-w-0">
                            <div className="mb-2 text-sm leading-relaxed">
                                <Link href={`/videos/${videoId}`} prefetch={false} className="font-medium wrap-anywhere hover:underline">{title}</Link>
                                {title===videoId&&<span className="ml-1 text-[13px] text-zinc-600 dark:text-zinc-400">（標題未收錄，以影片編號代替）</span>}
                                {analysisTitle?<AnalysisTitle className="mt-0.5 block text-[13px]" current={title===videoId?null:title} original={analysisTitle}/>
                                    :<span className="mt-0.5 block text-[13px] text-zinc-600 dark:text-zinc-400">AI 分析當時標題：未保存</span>}
                                <span className="mt-0.5 block text-[13px] text-zinc-600 dark:text-zinc-400">來源 · {event.channelTitle} · <Published at={publishedAt??null}/></span>
                                <span className="flex flex-wrap gap-x-4 text-[13px]">
                                    <Link href={`/videos/${videoId}`} prefetch={false} className={ui.link+" inline-flex min-h-9 items-center"}>開啟影片頁 →<span className="sr-only">：{title}</span></Link>
                                    <a href={`https://www.youtube.com/watch?v=${videoId}`} target="_blank" rel="noopener noreferrer" className={ui.link+" inline-flex min-h-9 items-center"}>在 YouTube 開啟 ↗<span className="sr-only">：{title}（另開視窗）</span></a>
                                </span>
                            </div>
                            <YouTubeFacade title={title!} videoId={videoId}/>
                            {event.evidence?.filter(item=>item.videoId===videoId).map(item=>
                                <details key={item.name} className="mt-1 text-[13px] text-zinc-700 dark:text-zinc-300">
                                    <summary className="cursor-pointer py-2"><ToneDot tone={item.tone}/> {item.name} · 標題語氣{item.tone} · 信心{item.confidence}</summary>
                                    <p className="border-l-2 border-zinc-300 pl-3 leading-relaxed dark:border-zinc-700">「{item.excerpt}」</p>
                                    <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">{item.reason} · {item.version}</p>
                                </details>)}
                        </li>)}
                    </ul>}
                    {!videos.length&&!event.invalidReferences&&<p className={ui.note}>這則事件沒有附上影片。</p>}
                    {(unavailable.length>0||event.invalidReferences>0)&&<details className="mt-3 text-sm text-zinc-600 dark:text-zinc-400">
                        <summary className="cursor-pointer py-3">另有 {count(unavailable.length+event.invalidReferences)} 則引用無法核對</summary>
                        <ul className="space-y-1">
                            {unavailable.map(v=><li key={v.videoId}><code>{v.videoId}</code> · {v.status}</li>)}
                            {event.invalidReferences>0&&<li>{count(event.invalidReferences)} 則影片編號格式無效</li>}
                        </ul>
                    </details>}
                </section>
            </div>
            <aside className="min-w-0 rounded-xl bg-zinc-50 px-4 py-3 dark:bg-zinc-900">
                <h2 className="mb-1 text-base font-semibold">同頻道當日其他事件</h2>
                {related.length>0?<ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
                    {related.map(r=><li key={r.href}>
                        <Link className="block py-3 text-sm leading-relaxed wrap-anywhere hover:underline" href={r.href} prefetch={false}>{r.title}
                            <span className="ml-2 whitespace-nowrap text-xs text-zinc-600 dark:text-zinc-400">{count(r.references)} 則引用</span>
                        </Link>
                    </li>)}
                </ul>:<p className="my-2 text-sm text-zinc-600 dark:text-zinc-400">這份彙整只引用這則事件。</p>}
                <Link className={ui.link+" flex min-h-11 items-center text-sm"} href={`${path}?date=${date}`}>查看頻道當日分析 →</Link>
                {/* Another day opens the channel's list: this event and its stored record belong to one date. */}
                <div className="mt-1 border-t border-zinc-200 pt-3 dark:border-zinc-800">
                    <h2 className="mb-2 text-base font-semibold">看這個頻道的其他日期</h2>
                    <DateJump action={path} date={date}/>
                </div>
            </aside>
        </div>
        <ReportMethod path={path} meta={meta} notes={[
            "影片依目前收錄的影片編號與所屬頻道核對。缺漏、重複或所屬頻道不符的引用保留核對狀態，暫不提供播放連結。",
            ...(event.snapshot?["同頻道其他事件取自同一份每日議題。頻道當日分析顯示該日最新版本，可能與此頁不同。"]:[])
        ]}/>
    </>;
}
