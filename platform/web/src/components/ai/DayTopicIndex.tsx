import {ChannelAvatar} from "@/components/ChannelAvatar";
import type {ChannelCoverage} from "@/lib/ai-topic-sources";
import type {TopicRow} from "@/lib/api";
import {count} from "@/lib/format";

/** Topics listed before the reader opens the rest; five rows fit the first phone screen. */
export const INDEX_LIMIT=5;
const summary="min-h-11 cursor-pointer py-3 text-sm font-medium text-brand-700 dark:text-brand-400";
const focus="focus-visible:outline-2 focus-visible:outline-brand-600";
function Topics({topics,start}:{topics:TopicRow[];start:number}){
    return <ol start={start+1} className="divide-y divide-zinc-200 dark:divide-zinc-800">{topics.map((topic,i)=><li key={topic.id}>
        <a href={`#topic-${topic.id}`} className={"-mx-2 flex min-h-11 gap-2 rounded-md px-2 py-2 text-sm leading-snug hover:bg-zinc-100 hover:text-brand-700 dark:hover:bg-zinc-800 dark:hover:text-brand-400 "+focus}>
            <span className="w-5 shrink-0 text-right tabular-nums text-zinc-600 dark:text-zinc-400">{start+i+1}</span>
            <span className="min-w-0"><span className="font-medium wrap-anywhere">{topic.title}</span>
                <span className="mt-0.5 block text-xs tabular-nums text-zinc-600 dark:text-zinc-400">{typeof topic.networkCount==="number"&&`${count(topic.networkCount)} 個媒體集團 · `}{count(topic.channelCount)} 個頻道</span>
            </span>
        </a>
    </li>)}</ol>;
}
function Channels({coverage,unresolved}:{coverage:ChannelCoverage[];unresolved:number}){
    return <>
        <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">數字是議題編號。沒列出只代表摘要未引用，不代表該頻道沒有報導。</p>
        <ul className="mt-1 divide-y divide-zinc-200 dark:divide-zinc-800">{coverage.map(channel=><li className="py-2" key={channel.channelId}>
            <span className="flex min-w-0 items-center gap-2 text-sm font-medium"><ChannelAvatar className="shrink-0" avatar={channel.avatar} title={channel.title} size={20}/><span className="min-w-0 wrap-anywhere">{channel.title}</span></span>
            <span className="mt-1 flex flex-wrap gap-1.5 pl-7">{channel.topics.map(topic=><a key={topic.id} href={`#topic-${topic.id}`} title={topic.title}
                aria-label={`議題 ${topic.index+1}：${topic.title}，${count(topic.references)} 次影片引用`}
                className={"inline-flex min-h-8 min-w-8 items-center justify-center rounded-md bg-zinc-100 px-2 text-sm tabular-nums hover:bg-brand-50 hover:text-brand-800 dark:bg-zinc-800 dark:hover:bg-brand-950 dark:hover:text-brand-200 "+focus}>{topic.index+1}</a>)}</span>
        </li>)}</ul>
        {unresolved>0&&<p className="mt-1 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">另有 {count(unresolved)} 則來源尚未核對，無法確認頻道，未列入對照。</p>}
    </>;
}

/** The day at a glance: what the topics are, and which channel's summary each one cites. It leads
 * the list on phones and stays beside it on wide screens. */
export function DayTopicIndex({topics,coverage}:{topics:TopicRow[];coverage:ChannelCoverage[]}){
    const rest=topics.slice(INDEX_LIMIT),unresolved=topics.reduce((n,t)=>n+t.unresolvedReferences.length,0);
    return <aside aria-label="議題與頻道對照" className="min-w-0 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto lg:px-2">
        <nav aria-label="議題目錄">
            <h2 className="text-base font-semibold">議題目錄</h2>
            <Topics topics={topics.slice(0,INDEX_LIMIT)} start={0}/>
            {rest.length>0&&<details className="border-t border-zinc-200 dark:border-zinc-800"><summary className={summary}>展開其餘 {count(rest.length)} 個議題</summary><Topics topics={rest} start={INDEX_LIMIT}/></details>}
        </nav>
        {coverage.length>0&&<details className="border-y border-zinc-200 dark:border-zinc-800"><summary className={summary}>哪家報導了哪些議題？（{count(coverage.length)} 個頻道）</summary><Channels coverage={coverage} unresolved={unresolved}/></details>}
    </aside>;
}
