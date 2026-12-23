import {Suspense} from "react";
import type {AiDaysData} from "@/lib/api";
import {RECOVERY_BUDGET_MS} from "@/components/people/observation-recovery";
import Link from "next/link";
import SectionTabs from "@/components/SectionTabs";
import {Heading,DataNotice,Unavailable,Tabs,Metric} from "@/components/ReportUI";
import {ReportMethod} from "@/components/ReportMethod";
import {AI_DAILY_CONDITIONS,dayHref} from "@/components/AiDailyBoard";
import {familyTabs} from "@/lib/report-navigation";
import {api,type Search} from "@/lib/api";
import {reportStyle as ui} from "@/lib/report-styles";
import {count,dateTime,first} from "@/lib/format";
import {PromptDetails,PromptStatus,promptTypeName,type Preview} from "./PromptDetails";
import {promptCondition,promptFilters,promptHref,promptPeriod,promptPeriodHref,shiftDay,type OmittedMedia,type PromptMedia} from "@/lib/ai-day-prompt-preview";
import {taipeiToday} from "@/lib/ai-hours-board";
/** The site filter box (Filters.tsx), without its outer margin inside this stacked column. */
const FORM=ui.form.replace("my-4 ","");

interface DayPrompt extends Preview {media?:PromptMedia[];omittedMedia?:OmittedMedia[]}
const omittedReasons:Record<string,string>={
    no_qualifying_events:"這個媒體沒有符合引用門檻與格式要求的事件。",
    duplicate_title:"媒體名稱重複，無法唯一對應來源。",
    missing_title:"來源缺少媒體名稱。",
    invalid_result:"無法解析這個媒體的摘要。",
};
const conditionLabel=(key:string)=>AI_DAILY_CONDITIONS.find(([k])=>k===key)?.[1]??key;

/** Compare independent sources only for a single day. The prompt data cannot
 * tell us why a channel in a stored report did not match the current selection. */
async function DailyScope({date,condition,eligible,included}:{date:string;condition:string;eligible:number;included:number}){
    let timer:ReturnType<typeof setTimeout>|undefined;
    try{
        const result=await Promise.race([
            api<AiDaysData>("ai/days",{date,condition},{optional:true}),
            new Promise<null>(resolve=>{timer=setTimeout(resolve,RECOVERY_BUDGET_MS,null);}),
        ]);
        if(!result?.ok)return null;
        const daily=result.response.data;
        const summaries=daily.sourceStats?.channels??daily.sourceChannels;
        if(daily.date!==date || daily.condition!==condition || typeof summaries!=="number")return null;
        return <p className="border-l-2 border-brand-600 pl-3 tabular-nums">
            <strong>同日議題</strong> 讀到 {count(summaries)} 個頻道的摘要。
            <strong>本次預覽</strong> 符合來源條件 {count(eligible)} 個，納入 {count(included)} 個。
        </p>;
    }catch{return null;}
    finally{clearTimeout(timer);}
}

function MediaTitle({channelId,title,videos}:{channelId:number;title:string;videos:number}){
    return <h3 className="flex flex-wrap items-baseline gap-x-2 text-base font-semibold leading-snug">
        <Link className="hover:text-brand-700 hover:underline dark:hover:text-brand-400" href={`/channels/${channelId}`}>{title}</Link>
        <span className="text-xs font-normal tabular-nums text-zinc-500">納入 {count(videos)} 次影片引用</span>
    </h3>;
}
function Media({media}:{media:PromptMedia}){
    return <article className={ui.panel}>
        <MediaTitle channelId={media.channelId} title={media.title} videos={media.videoCount}/>
        <ul className="mt-2 divide-y divide-zinc-200 text-sm leading-relaxed dark:divide-zinc-800">
            {media.events.map((e,i)=><li className="py-2" key={`${e.event}-${i}`}>
                <div className="font-medium text-zinc-900 dark:text-zinc-100">{e.event}</div>
                {e.description&&<p className="mt-0.5 text-zinc-700 dark:text-zinc-300">{e.description}</p>}
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-zinc-500">
                    <span className="tabular-nums">引用 {count(e.videoCount)} 支影片</span>
                    {e.keywords.slice(0,8).map(k=><Link key={k} className={ui.tag+" hover:bg-zinc-200 dark:hover:bg-zinc-700"} href={`/keywords/${encodeURIComponent(k)}/videos`}>{k}</Link>)}
                </div>
            </li>)}
        </ul>
    </article>;
}

function Omitted({media}:{media:OmittedMedia}){
    return <article className={ui.panel}>
        <MediaTitle channelId={media.channelId} title={media.title??`頻道 ${media.channelId}`} videos={0}/>
        <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">未納入。{omittedReasons[media.reason]??"原因請見原始條件。"}</p>
    </article>;
}

/** The Laravel /ai/days prompt preview (date and condition switchers, filter chips, prompt stats,
 * custom from/to period, the readonly prompt and each media's source events), drawn with the site's own tabs, cards and tags. */
export async function AiDayPromptBoard({apiPath,search,path}:{apiPath:string;search:Search;path:string}){
    const result=await api<DayPrompt>(apiPath,search);if(!result.ok)return <Unavailable path={path} search={search} status={result.status} title="提示詞預覽"/>;
    const {data,meta}=result.response,condition=promptCondition(path,search),period=promptPeriod(data.period);
    const media=data.media??null,omitted=data.omittedMedia??[],events=media?.reduce((n,m)=>n+m.events.length,0)??0,videos=media?.reduce((n,m)=>n+m.videoCount,0)??0;
    const filters=promptFilters(condition,search,data.sourceLimit);
    const scope=condition==="all"?"":" "+conditionLabel(condition);
    const title=!period?data.title:period.custom?`${period.from} – ${period.to}${scope} 彙整提示詞預覽`:`${period.from}${scope} 每日彙整提示詞預覽`;
    const href=(key:string)=>period?.custom?promptPeriodHref(period.from,period.to,key,search):promptHref(period!.from,key,search);
    return <>
        <Heading title={title} meta={meta} lead={<>{period?`${period.from} 00:00:00 – ${period.to} 23:59:59`:"—"} · 預覽於 {dateTime(meta.requestedAt)} · 台北時間</>}/>
        <DataNotice meta={meta}/>
        <Tabs items={familyTabs(path,search,meta.coverage)} active={path}/>
        <div className="space-y-4">
            {period&&<>
                <div className="paired-tabs flex flex-wrap items-center gap-x-4 gap-y-3">
                    <SectionTabs label="日期" tabs={[
                        {href:promptHref(shiftDay(period.from,-1),condition,search),label:`← ${shiftDay(period.from,-1)}`},
                        {href:href(condition),label:period.custom?`${period.from} – ${period.to}`:period.from,current:true},
                        ...(shiftDay(period.to,1)<=taipeiToday()?[{href:promptHref(shiftDay(period.to,1),condition,search),label:`${shiftDay(period.to,1)} →`}]:[]),
                    ]}/>
                    <SectionTabs label="條件" tabs={AI_DAILY_CONDITIONS.map(([key,label])=>({href:href(key),label,current:condition===key}))}/>
                </div>
                <form className={FORM} method="get" action="/ai/days/prompt">
                    {condition!=="all"&&<input type="hidden" name="condition" value={condition}/>}
                    {(["type","limit"] as const).map(key=>{const value=[search[key]].flat()[0];return value?<input key={key} type="hidden" name={key} value={value}/>:null;})}
                    <label className={ui.label+" max-sm:flex-[1_0_9.5rem]"}>開始日期<input className={ui.input} type="date" name="from" required defaultValue={period.from}/></label>
                    <label className={ui.label+" max-sm:flex-[1_0_9.5rem]"}>結束日期<input className={ui.input} type="date" name="to" required defaultValue={period.to}/></label>
                    <button className={ui.primary+" max-sm:w-full"} type="submit">套用期間</button>
                </form>
            </>}
            <div className="space-y-1 text-sm leading-relaxed">
                {period&&!period.custom&&media&&<Suspense fallback={null}>
                    <DailyScope date={period.from} condition={condition} eligible={data.sourceCount} included={media.length}/>
                </Suspense>}
                <p><strong>按預覽當下的資料組裝</strong> · 「{conditionLabel(condition)}」每個頻道只取期間相符的最新一份{promptTypeName(first(search.type)||"oneday")}摘要，最多 {count(data.sourceLimit)} 個頻道。每則事件須符合格式，至少須引用 {condition==="all"?2:1} 支影片。</p>
                {period && !period.custom && <p className="text-zinc-600 dark:text-zinc-400">
                    <Link prefetch={false} className={ui.link+" underline underline-offset-2"} href={dayHref(period.from,condition)}>同日議題</Link>可能採用先前儲存的彙整。{media?.length===0?"目前納入 0 個媒體，也不代表當天沒有議題。":"來源和篩選門檻不同，頻道與事件數可能有差異。"}
                </p>}
                <p>每個議題須有 2 至 6 家媒體報導，每家限選 1 則。預覽不會呼叫模型或寫入資料。{period?.custom&&"跨日範圍僅供預覽，每日彙整只處理單日。"}</p>
            </div>
            <section className="grid grid-cols-1 gap-3 sm:grid-cols-3" aria-label="提示詞統計">
                <Metric label="納入的媒體" value={media?count(media.length):"—"} unit="個" detail={`${count(data.sourceCount)} 個頻道符合本次來源條件 · 超出上限 ${count(data.omitted)}`}/>
                <Metric label="來源事件" value={media?count(events):"—"} unit="個" detail={media?`影片引用合計 ${count(videos)} 次`:"未提供引用統計"}/>
                <Metric label="輸出事件數" value={data.bounds?`${data.bounds.min} – ${data.bounds.max}`:"—"} unit="個" detail="要求模型輸出的事件數範圍"/>
            </section>
            {omitted.length>0&&<div className="text-sm leading-relaxed">
                <h2 className="font-semibold">未納入的原因</h2>
                {Array.from(new Set(omitted.map(m=>m.reason))).map(reason=><p key={reason}>
                    {count(omitted.filter(m=>m.reason===reason).length)} 個媒體 · {omittedReasons[reason]??"請查看原始條件。"}
                </p>)}
            </div>}
            <PromptStatus data={data}/>
            <PromptDetails data={data} filters={filters} omitted={omitted}/>
            {media&&(media.length>0||omitted.length>0)&&<section className="space-y-3" aria-labelledby="prompt-media">
                <h2 className="text-base font-semibold" id="prompt-media">媒體事件來源</h2>
                {media.map(m=><Media key={`${m.channelId}-${m.sourcePk}`} media={m}/>)}
                {omitted.map(m=><Omitted key={`${m.channelId}-${m.sourcePk}`} media={m}/>)}
            </section>}
        </div>
        <ReportMethod path={path} meta={meta} notes={[
            ...data.notes,
            "媒體事件來源取自提示詞。依各事件引用影片數合計由多到少排列，同一影片在不同事件可重複計入。每則事件最多列 8 個關鍵字。",
            "「全部」條件只納入引用 2 則以上影片的事件；其他條件納入至少 1 則。事件名稱須在該份摘要中唯一，並附描述和格式正確的影片編號。無符合事件、缺少媒體名稱、名稱重複或摘要無法解析的媒體列在最後，註明未納入的原因。超過上限的媒體只計數。",
            "日期以台北時間計。填入開始日期與結束日期可預覽自訂期間（最多 31 天），讀取區間正好是開始日期 00:00:00 至結束日期 23:59:59 的頻道摘要（週或累計等資料類型）；前後日切換回到單日並保留目前條件。",
        ]}/>
    </>;
}
