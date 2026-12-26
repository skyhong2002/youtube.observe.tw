import Link from "next/link";
import {channelEventHref} from "../../../../shared/channel-event-link";
import type {AiEventWallVideo} from "@/lib/api";
import {count} from "@/lib/format";
import {reportStyle as ui} from "@/lib/report-styles";

type Events=NonNullable<AiEventWallVideo["channelEvents"]>;
function List({events,dailyId}:{events:Events;dailyId:number}){
    return <ul className="space-y-1.5">{events.map((e,i)=>{
        const body=<><span className="font-medium">{e.channelTitle}</span> · {e.event}</>;
        return <li key={i}>{e.channelId>0&&e.source.id>0?<Link className={ui.link} prefetch={false} href={channelEventHref({
            channelId:e.channelId,pk:e.source.id,event:e.event,item:e.source.itemIndex,topic:e.topicId,
            snapshot:e.source.snapshotRunId?{dailyId,runId:e.source.snapshotRunId}:undefined,
        })}>{body}<span className="sr-only">，查看頻道事件</span></Link>:body}</li>;
    })}</ul>;
}
/** The channel events a wall video is cited by, as stored; a video without one says so. */
export function WallChannelEvents({events=[],dailyId}:{events?:Events;dailyId:number}){
    if(!events.length)return <p className="text-xs text-zinc-600 dark:text-zinc-400">未提供所屬事件</p>;
    return <div className="text-xs leading-relaxed wrap-anywhere">
        <p className="text-zinc-600 dark:text-zinc-400">所屬頻道事件{events.length>1&&` ${count(events.length)} 則`}</p>
        <List events={events.slice(0,1)} dailyId={dailyId}/>
        {events.length>1&&<details><summary className={ui.link+" cursor-pointer py-2"}>其餘 {count(events.length-1)} 則事件</summary><List events={events.slice(1)} dailyId={dailyId}/></details>}
    </div>;
}
