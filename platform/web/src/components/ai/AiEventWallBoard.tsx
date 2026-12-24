import {Published} from "./EventSources";
import {AnalysisTitle} from "./AnalysisTitle";
import {WallChannelEvents} from "./WallChannelEvents";
import Link from "next/link";
import {notFound} from "next/navigation";
import {api,rejectMalformedPayload,type AiEventData,type AiEventWallData,type AiEventWallVideo,type Search} from "@/lib/api";
import {eventTabs} from "@/lib/report-navigation";
import {reportStyle as ui} from "@/lib/report-styles";
import {count} from "@/lib/format";
import {aiEventTitle} from "@/lib/ai-event-board";
import {Heading,DataNotice,Unavailable,Tabs,SectionHeading} from "@/components/ReportUI";
import {ReportMethod} from "@/components/ReportMethod";
import {ChannelAvatar} from "@/components/ChannelAvatar";
import {VideoThumbnail} from "@/components/VideoThumbnail";
import {eventAnalysisNotes} from "@/components/EventAnalysis";

const TITLE="議題來源影片牆",SOURCE_VIDEO_LIMIT=48,WALL_CHANNELS=8;
const KIND_LABELS:Record<Exclude<AiEventWallVideo["kind"],"source">,string>={fact:"事實",opinion:"觀點",supporting:"支持者",opposing:"反對者",other:"其他觀點"};
function Card({video,dailyId}:{video:AiEventWallVideo;dailyId:number}){
    const href=`https://www.youtube.com/watch?v=${video.videoId}`,id=video.source?.channelId,media=video.media||video.source?.channelTitle||"YouTube";
    return <article className="overflow-hidden rounded-xl border border-zinc-300 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        <a className="relative block aspect-video bg-zinc-100 dark:bg-zinc-800" href={href} target="_blank" rel="noopener noreferrer" tabIndex={-1} aria-hidden="true">
            <VideoThumbnail videoId={video.videoId} title={video.title??video.label} fill sizes="(min-width: 1024px) 25vw, 50vw" className="rounded-none"/>
        </a>
        <div className="space-y-2 p-2.5 sm:p-3">
            <h2 className="line-clamp-4 text-sm font-semibold leading-snug"><a className="hover:text-brand-700 hover:underline dark:hover:text-brand-400" href={href} target="_blank" rel="noopener noreferrer" title={[video.label,video.title].filter(Boolean).join("\n")}>{video.label}<span className="sr-only">（另開視窗）</span></a></h2>
            <div className="flex min-w-0 items-center gap-1.5 text-xs text-zinc-600 dark:text-zinc-400">
                <ChannelAvatar className="shrink-0" avatar={video.source?.channelAvatar} title={media} size={16}/>
                {id?<Link className="truncate hover:underline" href={`/channels/${id}`}>{media}</Link>:<span className="truncate">{media}</span>}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-zinc-600 dark:text-zinc-400">
                {video.kind!=="source"&&<span className={ui.tag}>{KIND_LABELS[video.kind]}</span>}
                <Published at={video.publishedAt??null}/>
            </div>
            {/* A cited card is headed by the AI's words, so the video's own title is named apart. */}
            {video.kind==="source"?!video.title&&<p className="text-xs text-zinc-600 dark:text-zinc-400">影片標題未收錄，以影片編號代替</p>
                :<p className="text-xs leading-snug text-zinc-600 wrap-anywhere dark:text-zinc-400">{video.title?`影片標題：${video.title}`:"影片標題未收錄"}<AnalysisTitle className="mt-1 block" current={video.title} original={video.analysisTitle}/></p>}
            <WallChannelEvents events={video.channelEvents} dailyId={dailyId}/>
        </div>
    </article>;
}
// Two columns on phones, so a wall of 48+ videos is not one 220px-tall card per screen.
const Grid=({videos,label,dailyId}:{videos:AiEventWallVideo[];label:string;dailyId:number})=><section className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4" aria-label={label}>{videos.map(v=><Card key={v.videoId} video={v} dailyId={dailyId}/>)}</section>;

/** Who the listed videos come from. Each video appears once here, unlike the citation counts elsewhere. */
export function WallCoverage({videos}:{videos:AiEventWallVideo[]}){
    if(!videos.length)return null;
    const channels=new Map<string,{name:string;videos:number}>();
    for(const v of videos){
        const name=v.media||v.source?.channelTitle||"頻道名稱未記錄",key=v.source?.channelId?`id:${v.source.channelId}`:`name:${name}`,row=channels.get(key);
        if(row)row.videos++;else channels.set(key,{name:v.source?.channelTitle||name,videos:1});
    }
    const ranked=[...channels.values()].sort((a,b)=>b.videos-a.videos),rest=ranked.slice(WALL_CHANNELS);
    return <p className="text-sm leading-relaxed text-zinc-600 dark:text-zinc-400"><strong className="text-zinc-800 dark:text-zinc-200">本頁列出 {count(videos.length)} 支影片，每支只列一次</strong> · {ranked.slice(0,WALL_CHANNELS).map(c=>`${c.name} ${count(c.videos)} 支`).join("、")}{rest.length>0&&`，其餘 ${count(rest.length)} 個頻道共 ${count(rest.reduce((n,c)=>n+c.videos,0))} 支`}。引用次數會重複計算，可能比影片數多。</p>;
}
/** The Laravel /ai/events/{id}/wall layout: a thumbnail grid of the videos the event's AI
 * analyses cite, labelled with the cited headline, opinion or person and its source kind,
 * followed by the uncited source videos; both lists come from the wall report. */
export async function AiEventWallBoard({apiPath,search,path}:{apiPath:string;search:Search;path:string}){
    const result=await api<AiEventWallData>(apiPath,search);
    if(!result.ok){if(result.status===404)notFound();return <Unavailable status={result.status} title={TITLE}/>;}
    const {data,meta}=result.response;
    if(!Array.isArray(data.citedVideos)||!Array.isArray(data.sourceVideos)||!data.resolution){rejectMalformedPayload();return <Unavailable status={502} title={TITLE}/>;}
    const c=data.evidenceCoverage??{},skipped=Number(c.invalidCitations??0)+Number(c.outsideSnapshotCitations??0),cited=data.citedVideos,others=data.sourceVideos;
    const notesSource={title:data.event,dailyId:data.dailyId,resolution:data.resolution,evidenceCoverage:c} as AiEventData;
    return <>
        <Heading title={`${aiEventTitle(data.event,data.date)} 影片牆`} meta={meta} lead={<><Link className={ui.link+" underline underline-offset-2"} href={data.date?`/ai/days/${data.date}`:'/ai/days'}>每日彙整 #{data.dailyId}</Link> · 獨立事件分析引用 {count(cited.length)} 支 · 每日彙整與其他來源 {count(data.sourceVideosTotal)} 支</>}/>
        <DataNotice meta={meta}/>
        <Tabs items={eventTabs(path,search)} active={path}/>
        <div className="space-y-6">
            <div className="space-y-1"><WallCoverage videos={[...cited,...others]}/>
                {cited.length+others.length>0&&<p className="text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">{cited.length>0&&"AI 分析引用影片的卡片標題由 AI 撰寫，下方另列影片標題。"}影片標題與發布時間取自本站目前收錄的資料，時間為台北時間。</p>}
            </div>
            {cited.length?<Grid videos={cited} dailyId={data.dailyId} label="AI 分析引用影片"/>
                :<p className={ui.note}>目前沒有獨立事件分析引用的影片。{others.length>0&&"以下是每日彙整與其他來源的影片。"}</p>}
            {others.length>0&&<div>
                <SectionHeading title={`每日彙整與其他來源影片（${count(data.sourceVideosTotal)} 支）`}/>
                <Grid videos={others} dailyId={data.dailyId} label="其他來源影片"/>
                {data.sourceVideosTotal>others.length&&<p className="mt-3 text-xs text-zinc-500 dark:text-zinc-400">另有 {count(data.sourceVideosTotal-others.length)} 支來源影片未列出，本頁最多列出 {SOURCE_VIDEO_LIMIT} 支。</p>}
            </div>}
        </div>
        <ReportMethod path={path} meta={meta} notes={[
            "版面沿用舊版影片牆：先依序列出 AI 事件分析引用的影片，包括摘要分析的事實與觀點引用，以及人物分析中支持者、反對者與其他觀點人物的引用影片；同一支影片只列第一次出現的位置。",
            "卡片標題是 AI 分析寫下的事實標題、觀點內容或人物名稱，不是影片原標題；影片引用不代表已人工查證。",
            `其他來源影片是每日彙整分組與分析來源中未被 AI 分析引用的本地影片，依發布時間由新到舊，最多列 ${SOURCE_VIDEO_LIMIT} 支。`,
            "所屬頻道事件依每日彙整儲存的影片引用編號對應。彙整沒有列出該影片，或來源版本已變動而無法對應時，標示「未提供所屬事件」。",
            `來源每日資料 #${data.dailyId}；可呈現的分析 ${count(Number(c.visibleAnalyses??0))} 筆。`,
            ...(skipped>0?[`${count(skipped)} 筆引用的影片識別碼格式無效或不屬於生成時來源，未列入影片牆。`]:[]),
            ...eventAnalysisNotes(notesSource),
        ]}/>
    </>;
}
