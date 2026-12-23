import type {ReactNode} from "react";
import type {AiDaysData} from "@/lib/api";
import {topicTally} from "@/lib/ai-topic-sources";
import {count} from "@/lib/format";

function Scope({label,children}:{label:string;children:ReactNode}){
    return <div className="grid grid-cols-[6em_minmax(0,1fr)] items-baseline gap-x-3 py-1.5">
        <dt className="font-medium text-zinc-900 dark:text-zinc-100">{label}</dt>
        <dd>{children}</dd>
    </div>;
}

/** Sum each topic's own tally. The channel comparison counts an event shared by two topics once. */
export function DailyCitationScope({daily,preview,record}:{daily:AiDaysData;preview:ReactNode;record?:string}){
    const stats=daily.sourceStats;
    const references=daily.rows.reduce((sum,topic)=>sum+topicTally(topic).references,0);
    const partial=daily.rows.some(topic=>topic.unresolvedReferences.length>0);
    return <dl aria-label="每日議題與來源統計" title={record}
        className="divide-y divide-zinc-200 border-y border-zinc-200 text-sm leading-relaxed tabular-nums dark:divide-zinc-800 dark:border-zinc-800">
        <Scope label="讀取範圍">已讀 {count(stats?.channels??daily.sourceChannels)} 個頻道的摘要（名單共 {count(daily.channels)} 個）</Scope>
        <Scope label="達門檻事件">{stats?<>{count(stats.channelsWithEvents)} 個頻道、{count(stats.eventRows)} 則事件，<span className="whitespace-nowrap">共 {count(stats.videoRefs)} 次影片引用</span></>:"未提供事件統計"}</Scope>
        <Scope label="議題實際引用">{count(daily.rows.length)} 個議題，{partial&&"可追溯部分"}<span className="whitespace-nowrap">共 {count(references)} 次影片引用</span></Scope>
        {preview&&<Scope label="提示詞預覽">{preview}</Scope>}
    </dl>;
}
