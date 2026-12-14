import Link from "next/link";
import {eventPerspective} from "../../../../shared/ai-perspective";
import {ChannelAvatar} from "../ChannelAvatar";
import type {PeopleEvent, ToneEvidence} from "../../../../shared/people";
import {count} from "@/lib/format";
import {queryString} from "@/lib/query-string";
import {safeReportHref} from "@/lib/report-contract";
import {reportStyle as ui} from "@/lib/report-styles";
import {ToneDot} from "./ObservationControls";

const videoIdPattern = /^[\w-]{11}$/;
const minor = "text-xs text-zinc-600 dark:text-zinc-400";

function Citation({item, model}: {item: ToneEvidence; model: string | null}) {
    return <div className="border-l-2 border-zinc-300 pl-3 text-sm dark:border-zinc-700">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="inline-flex items-center gap-1.5 font-medium"><ToneDot tone={item.tone}/>{item.name} · {item.tone}</span>
            <span className={minor}>信心{item.confidence}</span>
            <a className={ui.link + " py-1 text-xs"} href={`https://www.youtube.com/watch?v=${item.videoId}`} target="_blank" rel="noopener noreferrer">
                原影片<span className="sr-only">（另開視窗）</span> ↗
            </a>
        </div>
        <p className="mt-1 leading-relaxed">標題摘錄「{item.excerpt}」</p>
        {item.reason &&
            <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">判斷依據 · {item.reason}</p>}
        <details className={minor+" mt-1"}><summary className="cursor-pointer py-1 hover:underline">AI 分析紀錄</summary>{model && model+" · "}{item.version}</details>
    </div>;
}

export function PeopleEventCard({event, person, days, date}: {event: PeopleEvent; person?: string; days?: number; date?: string}) {
    const range = queryString({date, days: days?.toString()});
    const supporting = event.videos.filter(v => videoIdPattern.test(v.videoId));
    const evidence = event.evidence.filter(e => (!person || e.name === person) && supporting.some(v => v.videoId === e.videoId));
    const {angle,camp,focus,derived} = eventPerspective(event);
    const others = event.people.filter(name => name !== person);
    const href = safeReportHref(event.href);
    return <article className="space-y-2 py-5 [overflow-wrap:anywhere]">
        <header className={"flex flex-wrap items-center gap-x-2 gap-y-1 "+minor}>
            <time className="tabular-nums" dateTime={event.date}>{event.date}</time>
            {person && <Link className={ui.link+" inline-flex min-w-0 items-center gap-1.5 font-medium"} prefetch={false} href={`/channels/${event.channelId}/insights${range}`}>
                <ChannelAvatar avatar={event.channelAvatar} title={event.channelTitle} size={18}/>
                <span>{event.channelTitle}</span>
            </Link>}
            {event.category && <span className={ui.tag}>{event.category}</span>}
        </header>
        <h3 className="text-base font-semibold leading-snug">
            {href ? <Link href={href} prefetch={false} className="hover:text-brand-700 hover:underline dark:hover:text-brand-400">
                {event.title} <span className={ui.link+" whitespace-nowrap text-xs font-medium"}>看事件 →</span>
            </Link> : event.title}
        </h3>
        {event.description && <p className="text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">{event.description}</p>}
        {!person && <div className={"flex flex-wrap gap-x-4 gap-y-1 "+minor}>
            {focus && <span>報導焦點 · {focus}</span>}
            {angle && <span>報導角度 · {angle}</span>}
            {camp && <span>陣營描述 · {camp}</span>}
            {derived && <span>查看事件可核對原始判讀</span>}
        </div>}
        {others.length > 0 && <div className="flex flex-wrap items-center gap-1.5">
            <span className={minor}>{person ? "同一事件" : "提及人物"}</span>
            {others.map(name => <Link key={name} prefetch={false} className={ui.tag+" min-h-10 items-center text-sm hover:underline"}
                href={`/people/${encodeURIComponent(name)}${range}`}>{name}</Link>)}
        </div>}
        {evidence.length > 0 && <Citation item={evidence[0]!} model={event.model}/>}
        {evidence.length > 1 && <details>
            <summary className={"cursor-pointer py-1.5 text-sm "+ui.link}>另有 {count(evidence.length - 1)} 筆語氣分析</summary>
            <div className="mt-2 space-y-3">{evidence.slice(1).map((item, i) =>
                <Citation key={i} item={item} model={event.model}/>)}</div>
        </details>}
        {supporting.length > 0 ? <details>
            <summary className="cursor-pointer py-1.5 text-sm text-zinc-700 hover:text-brand-700 dark:text-zinc-300 dark:hover:text-brand-400">
                事件引用影片 · {count(supporting.length)} 支
            </summary>
            <ul className="divide-y divide-zinc-200 text-sm dark:divide-zinc-800">
                {supporting.map(v => <li key={v.videoId}>
                    <Link href={`/videos/${v.videoId}`} prefetch={false} className={"block py-2 "+ui.link}>{v.title || v.videoId}</Link>
                </li>)}
            </ul>
        </details> : <p className={minor}>尚無可核對的引用影片</p>}
    </article>;
}
