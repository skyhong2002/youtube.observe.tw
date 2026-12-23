import Link from "next/link";
import {RECOVERY_BUDGET_MS} from "@/components/people/observation-recovery";
import {channelDayHref} from "@/lib/ai-date-evidence";
import {comparePrompt,omissionReason,type ComparedChannel,type PromptSelection} from "@/lib/ai-day-prompt-comparison";
import {api,type AiDaysData} from "@/lib/api";
import {count} from "@/lib/format";
import {reportStyle as ui} from "@/lib/report-styles";

const muted="text-zinc-600 dark:text-zinc-400";
/** Rows shown before the rest fold away; differences are sorted first. */
const VISIBLE=8;
interface Props extends PromptSelection {date:string;typeName:string;conditionLabel:string}

function DailyCell({channel:{daily},uncited,all}:{channel:ComparedChannel;uncited:number;all:boolean}){
    if(!daily)return <span className={muted}>{uncited?"議題未引用，未提供是否讀過":"不在已讀頻道中"}</span>;
    const threshold=!all?"":daily.qualified?"，達 2 支門檻":daily.qualified===false?"，未達 2 支門檻":"，引用的事件未達 2 支門檻";
    return <>
        {count(daily.events)} 則事件、{count(daily.references)} 次影片引用{threshold}
        {daily.recordIds.length>0&&<span className={"block text-xs "+muted}>摘要 #{daily.recordIds.join("、#")}</span>}
    </>;
}
function PromptCell({channel:{daily,prompt}}:{channel:ComparedChannel}){
    if(prompt.state==="unselected")return <><strong>來源選取時未列入</strong><span className={"block text-xs "+muted}>尚未檢查名稱、格式或引用數</span></>;
    if(prompt.state==="unlisted")return <><strong>未列出</strong><span className={"block text-xs "+muted}>未通過來源選取，或超出頻道上限，無法分辨</span></>;
    const same=daily?.recordIds.length?daily.recordIds.includes(prompt.recordId)?"，同一筆":"，與同日議題不同筆":"";
    return <>
        {prompt.state==="included"?<><strong>已納入</strong> · {count(prompt.events)} 則事件、{count(prompt.references)} 次影片引用</>
            :<><strong>未納入</strong> · {omissionReason(prompt.reason)}</>}
        <span className={"block text-xs "+muted}>摘要 #{prompt.recordId}{same}</span>
    </>;
}

function Channels({rows,date,uncited,all,label}:{rows:ComparedChannel[];date:string;uncited:number;all:boolean;label:string}){
    const cell="py-2.5 pr-4 align-top max-sm:block max-sm:border-0 max-sm:py-0.5 max-sm:pr-0 max-sm:before:block max-sm:before:text-xs max-sm:before:text-zinc-600 max-sm:before:content-[attr(data-label)] dark:max-sm:before:text-zinc-400";
    return <table className="w-full table-fixed text-left text-sm leading-relaxed tabular-nums max-sm:block" aria-label={label}>
        <thead className={"border-b border-zinc-300 text-xs max-sm:hidden dark:border-zinc-700 "+muted}>
            <tr><th className="w-1/4 py-2 pr-4 font-medium" scope="col">頻道</th><th className="py-2 pr-4 font-medium" scope="col">同日議題引用</th><th className="py-2 font-medium" scope="col">本次預覽</th></tr>
        </thead>
        <tbody className="divide-y divide-zinc-200 max-sm:block dark:divide-zinc-800">
            {rows.map(channel=><tr className="max-sm:block max-sm:py-2.5" key={channel.channelId}>
                <th className="py-2.5 pr-4 align-top font-medium wrap-anywhere max-sm:block max-sm:border-0 max-sm:py-0" scope="row">
                    <Link prefetch={false} className={ui.link} href={channelDayHref(String(channel.channelId),date)}>{channel.title}<span className="sr-only"> 當日分析</span></Link>
                </th>
                <td className={cell} data-label="同日議題引用"><DailyCell channel={channel} uncited={uncited} all={all}/></td>
                <td className={cell} data-label="本次預覽"><PromptCell channel={channel}/></td>
            </tr>)}
        </tbody>
    </table>;
}

function Criteria({daily,condition,conditionLabel,typeName}:{daily:AiDaysData}&Pick<Props,"condition"|"conditionLabel"|"typeName">){
    const all=condition==="all";
    const origin=daily.source!=="daily-cache"?"由目前已發布的頻道摘要重新分組"
        :daily.lineage?.state==="snapshot-unavailable"?"已存彙整，生成時的來源快照無法讀取"
        :daily.lineage?.state==="immutable-snapshot"?"已存彙整，頻道取自生成當時的快照":"已存彙整，頻道取自當時的名單";
    const rows:[string,string,string][]=[
        ["來源",origin,"按預覽當下的資料重新選取"],
        ["選取",daily.source==="daily-cache"?"沿用上述頻道，不按現行條件重選":`當日最新一份單日、累計或未標類型的摘要，不限產生者${all?"":`，屬「${conditionLabel}」分類`}`,
            `期間起訖相符的最新一份${typeName}摘要，由系統（CLI）產生且未刪除${all?"":`，屬「${conditionLabel}」分類`}`],
        ["門檻",all?"事件有標題，引用至少 2 支影片":"事件有標題即可",
            `頻道名稱不重複。事件名稱在摘要中不重複、附描述、影片編號全部有效，引用至少 ${all?2:1} 支影片`],
    ];
    return <details className="text-sm leading-relaxed">
        <summary className={"min-h-11 cursor-pointer py-2.5 font-medium "+ui.link}>比較兩邊的選取條件</summary>
        <dl className="mb-2 space-y-3">
            {rows.map(([label,stored,current])=><div className="grid gap-x-4 sm:grid-cols-[3rem_1fr_1fr]" key={label}>
                <dt className="font-medium">{label}</dt>
                <dd><span className={muted}>同日議題</span> {stored}</dd>
                <dd><span className={muted}>本次預覽</span> {current}</dd>
            </div>)}
        </dl>
    </details>;
}

export function PromptComparisonView({daily,...props}:Props&{daily:AiDaysData}){
    const {date,condition,conditionLabel,typeName,media,sourceCount}=props,all=condition==="all";
    const {channels,uncited,unresolved}=comparePrompt(daily,props),stats=daily.sourceStats;
    const has=(state:ComparedChannel["prompt"]["state"])=>channels.some(c=>c.prompt.state===state);
    const table={date,uncited,all},rest=channels.slice(VISIBLE);
    return <section className={ui.panel} aria-labelledby="prompt-comparison">
        <h2 className="text-base font-semibold" id="prompt-comparison">與同日議題逐頻道對照</h2>
        <p className="mt-1 text-sm leading-relaxed tabular-nums">
            <strong>同日議題</strong> 已讀 {count(stats?.channels??daily.sourceChannels)} 個頻道{stats&&<>，{count(stats.channelsWithEvents)} 個達門檻，達門檻事件引用 {count(stats.videoRefs)} 次</>}。
            <strong> 本次預覽</strong> {count(sourceCount)} 個符合來源條件，納入 {count(media.length)} 個。
        </p>
        {channels.length>0&&<div className="mt-2">
            <Channels rows={channels.slice(0,VISIBLE)} label="頻道對照" {...table}/>
            {rest.length>0&&<details>
                <summary className={"min-h-11 cursor-pointer border-t border-zinc-200 py-2.5 text-sm dark:border-zinc-800 "+ui.link}>其餘 {count(rest.length)} 個頻道</summary>
                <Channels rows={rest} label="其餘頻道對照" {...table}/>
            </details>}
        </div>}
        <div className={"mt-2 space-y-1 text-sm leading-relaxed "+muted}>
            {has("unselected")&&<p>「來源選取時未列入」表示查無同時符合期間、{typeName}類型、系統產生、未刪除{!all&&`與「${conditionLabel}」分類`}的摘要。預覽沒有逐筆原因，無法斷定是哪一項不符。</p>}
            {uncited>0&&<p>另有 {count(uncited)} 個頻道已讀但未被議題引用，同日議題沒有提供名單，無法逐一對照。</p>}
            {unresolved>0&&<p>議題中另有 {count(unresolved)} 個媒體名稱對應不到頻道摘要，未列入對照。</p>}
        </div>
        <Criteria daily={daily} condition={condition} conditionLabel={conditionLabel} typeName={typeName}/>
    </section>;
}

/** Reads the same day's topics once, within a fixed budget. The preview itself never waits for it. */
export async function PromptDailyComparison(props:Props){
    let timer:ReturnType<typeof setTimeout>|undefined;
    let daily:AiDaysData|null=null;
    try{
        const result=await Promise.race([
            api<AiDaysData>("ai/days",{date:props.date,condition:props.condition},{optional:true}),
            new Promise<null>(resolve=>{timer=setTimeout(resolve,RECOVERY_BUDGET_MS,null);}),
        ]);
        if(result?.ok)daily=result.response.data;
    }catch{/* The preview stands on its own; only the comparison is missing. */}
    finally{clearTimeout(timer);}
    if(!daily||!Array.isArray(daily.rows)||daily.date!==props.date||daily.condition!==props.condition)
        return <p role="status" className={"text-sm "+muted}>同日議題目前讀不到，無法逐頻道對照。提示詞預覽不受影響。</p>;
    if(daily.source==="none")return <p className={"text-sm "+muted}>同日議題沒有可讀的頻道摘要，無法逐頻道對照。</p>;
    return <PromptComparisonView {...props} daily={daily}/>;
}
