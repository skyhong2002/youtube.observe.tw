import Link from "next/link";
import {AdoptedSources,DailyCitationScope} from "./DailyCitationScope";
import type {ReactNode} from "react";
import {channelDayHref} from "@/lib/ai-date-evidence";
import {comparePrompt,failedStep,publishedSources,omissionReason,passedSteps,unknownCheck,type ComparedChannel,type FailedStep,type PublishedChannel,type PromptSelection} from "@/lib/ai-day-prompt-comparison";
import {api,type AiDaysData} from "@/lib/api";
import {count} from "@/lib/format";
import {dayHref} from "@/components/AiDailyBoard";
import {reportStyle as ui} from "@/lib/report-styles";

const muted="text-zinc-600 dark:text-zinc-400";
/** Rows shown before the rest fold away; differences are sorted first. */
const VISIBLE=8;
/** The published topics lead this page, and a full day of them takes the API one to two seconds: longer than the budget for side checks. */
const PUBLISHED_BUDGET_MS=6000;
interface Props extends PromptSelection {date:string;typeName:string;conditionLabel:string}

function DailyCell({channel:{daily},uncited,all}:{channel:ComparedChannel;uncited:number;all:boolean}){
    if(!daily)return <span className={muted}>{uncited?"未見議題引用，無法確認是否已讀":"不在已讀頻道中"}</span>;
    const threshold=!all?"":daily.qualified?"，達 2 支門檻":daily.qualified===false?"，未達 2 支門檻但議題仍引用":"，引用的事件未達 2 支門檻但議題仍引用";
    return <>
        {count(daily.events)} 則事件、{count(daily.references)} 次影片引用{threshold}
        {daily.recordIds.length>0&&<span className={"block text-xs "+muted}>摘要 #{daily.recordIds.join("、#")}</span>}
    </>;
}
type Selection=Pick<Props,"sourceChecks"|"sourceCount"|"conditionLabel">;
/** Conditions, field names and codes: enough to check a reason, one step behind it. */
export function ConditionDetails({step,children}:{step?:FailedStep;children?:ReactNode}){
    return <details className={"text-[13px] "+muted}>
        <summary className="cursor-pointer py-2">查證條件<span className="sr-only">與原始代碼</span></summary>
        {step&&<>
            <span className="block">條件：{step.name}（<code className="wrap-anywhere">{step.code}</code>）</span>
            <span className="block">要求：{step.required}</span>
            <span className="block">實際：{step.actual}</span>
        </>}
        {children}
    </details>;
}
/** The first unmet condition in one plain sentence, with its values and field behind it. */
function Reason({channel:{check,prompt},selection:{sourceChecks,sourceCount,conditionLabel}}:{channel:ComparedChannel;selection:Selection}){
    const failed=sourceChecks&&!("unknown" in check)?failedStep(check,sourceChecks,sourceCount,conditionLabel):null;
    const unknown="unknown" in check?unknownCheck(check):null;
    if("unknown" in check||!failed)return prompt.state==="omitted"
        ?<><strong>未納入</strong> · {omissionReason(prompt.reason)}</>
        :<><strong>未納入，原因無法判定</strong><span className="block">{unknown?.reason}{prompt.state==="unlisted"&&"也可能超出頻道上限。"}</span>
            {unknown&&<ConditionDetails><span className="block wrap-anywhere">{unknown.code}</span></ConditionDetails>}</>;
    return <>
        <strong>未納入</strong> · {failed.reason}
        <ConditionDetails step={failed}><span className="block">{check.passed.length>0?`已通過：${passedSteps(check)}。`:"這是第一個條件。"}{check.failed!=="event_videos"&&"後續條件未檢查。"}</span></ConditionDetails>
    </>;
}
function PromptCell({channel,selection}:{channel:ComparedChannel;selection:Selection}){
    const {daily,prompt,check}=channel;
    const same="recordId" in prompt&&daily?.recordIds.length?daily.recordIds.includes(prompt.recordId)?"，同一筆":"，與同日議題不同筆":"";
    return <>
        {prompt.state==="included"?<><strong>已納入</strong> · {count(prompt.events)} 則事件、{count(prompt.references)} 次影片引用
            {"passed" in check&&<span className={"block text-xs "+muted}>已通過全部 {count(check.passed.length)} 項條件</span>}</>
            :<Reason channel={channel} selection={selection}/>}
        {"recordId" in prompt&&<span className={"block text-xs "+muted}>摘要 #{prompt.recordId}{same}</span>}
    </>;
}

function Channels({rows,date,uncited,all,label,selection}:{rows:ComparedChannel[];date:string;uncited:number;all:boolean;label:string;selection:Selection}){
    const cell="py-2.5 pr-4 align-top max-sm:block max-sm:border-0 max-sm:py-0.5 max-sm:pr-0 max-sm:before:block max-sm:before:text-xs max-sm:before:text-zinc-600 max-sm:before:content-[attr(data-label)] dark:max-sm:before:text-zinc-400";
    return <table className="w-full table-fixed text-left text-sm leading-relaxed tabular-nums max-sm:block" aria-label={label}>
        <thead className={"border-b border-zinc-300 text-xs max-sm:hidden dark:border-zinc-700 "+muted}>
            <tr><th className="w-1/4 py-2 pr-4 font-medium" scope="col">頻道</th><th className="py-2 pr-4 font-medium" scope="col">同日議題引用</th><th className="py-2 font-medium" scope="col">本次模擬</th></tr>
        </thead>
        <tbody className="divide-y divide-zinc-200 max-sm:block dark:divide-zinc-800">
            {rows.map(channel=><tr className="max-sm:block max-sm:py-2.5" key={channel.channelId}>
                <th className="py-2.5 pr-4 align-top font-medium wrap-anywhere max-sm:block max-sm:border-0 max-sm:py-0" scope="row">
                    <Link prefetch={false} className={ui.link} href={channelDayHref(String(channel.channelId),date)}>{channel.title}<span className="sr-only"> 當日分析</span></Link>
                </th>
                <td className={cell} data-label="同日議題引用"><DailyCell channel={channel} uncited={uncited} all={all}/></td>
                <td className={cell} data-label="本次模擬"><PromptCell channel={channel} selection={selection}/></td>
            </tr>)}
        </tbody>
    </table>;
}

function Criteria({daily,condition,conditionLabel,typeName,sourceChecks}:{daily:AiDaysData}&Pick<Props,"condition"|"conditionLabel"|"typeName"|"sourceChecks">){
    const all=condition==="all",snapshot=daily.lineage?.state==="immutable-snapshot";
    const origin=daily.source!=="daily-cache"?"由目前已發布的頻道摘要重新分組"
        :daily.lineage?.state==="snapshot-unavailable"?"已存彙整，生成時的來源快照無法讀取"
        :snapshot?"已存彙整，頻道取自生成當時的快照":"已存彙整，頻道取自當時的名單";
    const fields=sourceChecks?`。查詢欄位：data_type=${sourceChecks.required.dataType}、user_token=${sourceChecks.required.producer}、del_flag 為空`:"";
    const rows:[string,string,string][]=[
        ["來源",origin,"按預覽當下的資料重新選取"],
        ["選取",daily.source==="daily-cache"?"沿用上述頻道，不按現行條件重選":`當日最新一份單日、累計或未標類型的摘要，不限由誰產生${all?"":`，屬「${conditionLabel}」分類`}`,
            `期間起訖相符的最新一份${typeName}摘要，由本站自動產生且未刪除${all?"":`，屬「${conditionLabel}」分類`}${fields}`],
        ["門檻",all?`頻道統計只計有標題且引用至少 2 支影片的事件。${snapshot?"生成時的來源不含只列 1 支影片的事件。":"議題也可引用只列 1 支影片的事件。"}`:"事件有標題即可列入頻道統計。",
            `頻道名稱不重複。事件名稱在摘要中不重複、附描述、影片編號格式正確，引用至少 ${all?2:1} 支影片`],
    ];
    return <details className="text-sm leading-relaxed">
        <summary className={"min-h-11 cursor-pointer py-2.5 font-medium "+ui.link}>比較兩邊的選取條件</summary>
        <ul className="list-disc space-y-1 pl-5">
            <li>預覽按目前資料重選，不沿用同日議題的頻道。</li>
            <li>預覽只採本站自動產生的{typeName}摘要{!snapshot&&"，同日議題不限由誰產生"}。</li>
            <li>預覽的事件至少引用 {all?2:1} 支影片{all&&!snapshot&&"，議題也可引用只列 1 支的事件"}。</li>
        </ul>
        <details>
            <summary className={"min-h-11 cursor-pointer py-2.5 font-medium "+ui.link}>完整條件與計數方式</summary>
            <p className="mb-2">按頻道編號配對。各議題分開計算引用次數，逐頻道對照時，同一則事件即使被多個議題引用，也只計一次。</p>
            <dl className="mb-2 space-y-3">
                {rows.map(([label,stored,current])=><div className="grid gap-x-4 sm:grid-cols-[3rem_1fr_1fr]" key={label}>
                    <dt className="font-medium">{label}</dt>
                    <dd><span className={muted}>同日議題</span> {stored}</dd>
                    <dd><span className={muted}>本次模擬</span> {current}</dd>
                </div>)}
            </dl>
        </details>
    </details>;
}

/** What the day's published topics cite, channel by channel. This is what the AI output rests on. */
export function PublishedSources({daily,date}:{daily:AiDaysData;date:string}){
    const channels=publishedSources(daily),unresolved=new Set(daily.rows.flatMap(topic=>topic.unresolvedReferences.map(r=>r.channelTitle))).size;
    const row=(c:PublishedChannel)=><li className="grid gap-x-4 py-2.5 sm:grid-cols-[minmax(9rem,24%)_minmax(0,1fr)]" key={c.channelId}>
        <Link prefetch={false} className={ui.link+" font-medium wrap-anywhere"} href={channelDayHref(String(c.channelId),date)}>{c.title}<span className="sr-only"> 當日分析</span></Link>
        <ul className="min-w-0 space-y-1">{c.events.map(e=><li className="flex flex-wrap justify-between gap-x-4" key={e.key}>
            <span className="min-w-0 wrap-anywhere">{e.event}</span>
            <span className={"whitespace-nowrap "+muted}>{count(e.references)} 次影片引用{e.record&&` · 摘要 #${e.record}`}</span>
        </li>)}</ul>
    </li>;
    const rest=channels.slice(VISIBLE);
    return <section className={ui.panel+" text-sm leading-relaxed tabular-nums"} aria-labelledby="published-sources">
        <h2 className="text-base font-semibold" id="published-sources">已發布議題採用的來源</h2>
        <p className="mt-1">{daily.rows.length?<AdoptedSources daily={daily}/>:"這一天沒有已發布的議題。"}</p>
        {daily.lineage?.state==="snapshot-unavailable"&&<p className={"mt-1 "+muted}>生成時的來源快照無法讀取。</p>}
        {unresolved>0&&<p className={"mt-1 "+muted}>議題中另有 {count(unresolved)} 個媒體名稱對應不到頻道摘要，未列在下方。</p>}
        {channels.length>0&&<ul className="mt-2 divide-y divide-zinc-200 border-y border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800" aria-label="各頻道採用的事件">{channels.slice(0,VISIBLE).map(row)}</ul>}
        {rest.length>0&&<details><summary className={"min-h-11 cursor-pointer py-2.5 "+ui.link}>其餘 {count(rest.length)} 個頻道</summary>
            <ul className="divide-y divide-zinc-200 dark:divide-zinc-800" aria-label="其餘頻道採用的事件">{rest.map(row)}</ul></details>}
        <p className="mt-2"><Link prefetch={false} className={ui.link+" inline-flex min-h-11 items-center font-medium"} href={dayHref(date,daily.condition??"all")}>回每日議題核對來源影片 →</Link></p>
        <details>
            <summary className={"min-h-11 cursor-pointer py-2.5 font-medium "+ui.link}>讀取範圍與引用統計</summary>
            <DailyCitationScope daily={daily} preview={null}/>
        </details>
    </section>;
}

export function PromptComparisonView({daily,...props}:Props&{daily:AiDaysData}){
    const {date,condition,conditionLabel,typeName,media,sourceCount}=props,all=condition==="all";
    const {channels,uncited}=comparePrompt(daily,props);
    const table={date,uncited,all,selection:props},rest=channels.slice(VISIBLE);
    // Said before the table only when a listed channel shows it.
    const below=all&&daily.lineage?.state!=="immutable-snapshot"&&channels.some(c=>c.daily&&c.daily.qualified!==true);
    return <section className={ui.panel} aria-labelledby="prompt-comparison">
        <h2 className="text-base font-semibold" id="prompt-comparison">模擬與已發布議題的逐頻道對照</h2>
        <p className="mt-1 text-sm leading-relaxed tabular-nums">{count(sourceCount)} 個頻道符合模擬的來源條件，納入 {count(media.length)} 個。已發布的議題不受影響。</p>
        <div className={"mt-2 space-y-1 text-sm leading-relaxed "+muted}>
            {below&&<p>2 支影片的門檻只用於統計和提示詞選材，同日議題仍可引用未達門檻的事件。</p>}
            {uncited>0&&<p>另有 {count(uncited)} 個已讀頻道無法從議題引用辨識，未提供名單，無法逐一對照。</p>}
        </div>
        {channels.length>0&&<div className="mt-2">
            <Channels rows={channels.slice(0,VISIBLE)} label="頻道對照" {...table}/>
            {rest.length>0&&<details>
                <summary className={"min-h-11 cursor-pointer border-t border-zinc-200 py-2.5 text-sm dark:border-zinc-800 "+ui.link}>其餘 {count(rest.length)} 個頻道</summary>
                <Channels rows={rest} label="其餘頻道對照" {...table}/>
            </details>}
        </div>}
        <Criteria daily={daily} condition={condition} conditionLabel={conditionLabel} typeName={typeName} sourceChecks={props.sourceChecks}/>
    </section>;
}

/** The simulated selection, folded behind the published one so its counts are not read as what the AI used. */
export function PromptSimulation({open=false,children}:{open?:boolean;children:ReactNode}){
    return <details open={open} className="rounded-xl border border-zinc-300 px-4 dark:border-zinc-700">
        <summary className="min-h-12 cursor-pointer py-3"><span className="font-semibold">依目前資料模擬提示詞</span>
            <span className={"block text-sm font-normal leading-relaxed "+muted}>技術檢視。來源按現在的資料重選，不是議題生成時的輸入。</span></summary>
        <div className="space-y-4 border-t border-zinc-200 py-4 dark:border-zinc-800">{children}</div>
    </details>;
}

/** Reads the same day's topics once, within a fixed budget, then puts what they cite before the simulation in `children`.
 * The page waits at most that long, then says the topics could not be read. */
export async function PromptDailyComparison({children,...props}:Props&{children?:ReactNode}){
    let timer:ReturnType<typeof setTimeout>|undefined;
    let daily:AiDaysData|null=null;
    try{
        const result=await Promise.race([
            api<AiDaysData>("ai/days",{date:props.date,condition:props.condition},{optional:true}),
            new Promise<null>(resolve=>{timer=setTimeout(resolve,PUBLISHED_BUDGET_MS,null);}),
        ]);
        if(result?.ok)daily=result.response.data;
    }catch{/* The preview stands on its own; only the comparison is missing. */}
    finally{clearTimeout(timer);}
    if(!daily||!Array.isArray(daily.rows)||daily.date!==props.date||daily.condition!==props.condition)
        return <><p role="status" className={"text-sm "+muted}>同日議題目前讀不到，無法列出已採用的來源。以下模擬不受影響。</p><PromptSimulation open>{children}</PromptSimulation></>;
    if(daily.source==="none")return <><p className={"text-sm "+muted}>同日議題沒有可讀的頻道摘要，無法列出已採用的來源。</p><PromptSimulation open>{children}</PromptSimulation></>;
    return <>
        <PublishedSources daily={daily} date={props.date}/>
        <PromptSimulation><PromptComparisonView {...props} daily={daily}/>{children}</PromptSimulation>
    </>;
}
