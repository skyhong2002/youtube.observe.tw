import Link from "next/link";
import {Held} from '@/components/Held';
import SectionTabs from "@/components/SectionTabs";
import {Heading,DataNotice,Unavailable,Tabs} from "@/components/ReportUI";
import {ReportMethod} from "@/components/ReportMethod";
import {AI_DAILY_CONDITIONS,dayHref} from "@/components/AiDailyBoard";
import {familyTabs} from "@/lib/report-navigation";
import {api,type Search} from "@/lib/api";
import {reportStyle as ui} from "@/lib/report-styles";
import {count,dateTime,first} from "@/lib/format";
import {ConditionDetails,PromptDailyComparison} from "./PromptDailyComparison";
import {channelCheck,failedStep,omissionReason} from "@/lib/ai-day-prompt-comparison";
import type {PromptSourceChecks} from "../../../../api/src/contracts";
import {PromptDetails,PromptStatus,promptTypeName,type Preview} from "./PromptDetails";
import {promptCondition,promptFilters,promptHref,promptPeriod,promptPeriodHref,shiftDay,type OmittedMedia,type PromptMedia} from "@/lib/ai-day-prompt-preview";
import {taipeiToday} from "@/lib/ai-hours-board";
/** The site filter box (Filters.tsx), without its outer margin inside this stacked column. */
const FORM=ui.form.replace("my-4 ","");

interface DayPrompt extends Preview {media?:PromptMedia[];omittedMedia?:OmittedMedia[];sourceChecks?:PromptSourceChecks}
const conditionLabel=(key:string)=>AI_DAILY_CONDITIONS.find(([k])=>k===key)?.[1]??key;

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

/** One plain line per reason with its channels; the condition behind it opens below, and the planner's
 * reason codes stay under 原始條件與技術代碼. */
function Omitted({media,checks,sourceCount,condition}:{media:OmittedMedia[];checks?:PromptSourceChecks;sourceCount:number;condition:string}){
    const explain=(m:OmittedMedia)=>{
        const check=channelCheck(m.channelId,checks),failed=checks&&!("unknown" in check)?failedStep(check,checks,sourceCount,condition):null;
        return {reason:failed?failed.reason+"。":omissionReason(m.reason),failed};
    };
    const reasons=media.map(m=>({...m,...explain(m)}));
    return <div className={ui.panel+" text-sm leading-relaxed"}>
        <h3 className="font-semibold">未納入的媒體</h3>
        <dl className="mt-2 space-y-2">
            {[...new Set(reasons.map(m=>m.reason))].map(reason=>{
                const channels=reasons.filter(m=>m.reason===reason);
                return <div key={reason}>
                    <dt>{reason} <span className="tabular-nums text-zinc-600 dark:text-zinc-400">{count(channels.length)} 個</span></dt>
                    {channels[0]!.failed&&<dd><ConditionDetails step={channels[0]!.failed}/></dd>}
                    <dd className="flex flex-wrap gap-x-4 wrap-anywhere">{channels.map(m=><Link className={ui.link+" py-1"} prefetch={false} href={`/channels/${m.channelId}`} key={`${m.channelId}-${m.sourcePk}`}>{m.title??`頻道 ${m.channelId}`}</Link>)}</dd>
                </div>;
            })}
        </dl>
    </div>;
}

/** The Laravel /ai/days prompt preview (date and condition switchers, filter chips, prompt stats,
 * custom from/to period, the readonly prompt and each media's source events), drawn with the site's own tabs, cards and tags. */
export async function AiDayPromptBoard({apiPath,search,path}:{apiPath:string;search:Search;path:string}){
    const result=await api<DayPrompt>(apiPath,search);if(!result.ok)return <Unavailable path={path} search={search} status={result.status} title="AI 讀取資料"/>;
    const {data,meta}=result.response,condition=promptCondition(path,search),period=promptPeriod(data.period);
    const media=data.media??null,omitted=data.omittedMedia??[],events=media?.reduce((n,m)=>n+m.events.length,0)??0,videos=media?.reduce((n,m)=>n+m.videoCount,0)??0;
    const filters=promptFilters(condition,search,data.sourceLimit);
    const scope=condition==="all"?"":" "+conditionLabel(condition);
    const typeName=promptTypeName(first(search.type)||"oneday");
    const title=!period?data.title:period.custom?`${period.from} – ${period.to}${scope} AI 讀取資料`:`${period.from}${scope} AI 讀取資料`;
    const href=(key:string)=>period?.custom?promptPeriodHref(period.from,period.to,key,search):promptHref(period!.from,key,search);
    const simulation=<>
            <section aria-labelledby="prompt-preview" className="text-sm leading-relaxed tabular-nums">
                <h2 className="mb-2 text-base font-semibold" id="prompt-preview">模擬結果</h2>
                <PromptStatus data={data}/>
                <p className="mt-1 font-medium">{media
                    ?<>本次預覽納入 {count(media.length)} 個頻道、{count(events)} 則事件，共 <span className="whitespace-nowrap">{count(videos)} 次影片引用。</span></>
                    :"本次預覽未提供頻道與引用統計。"}</p>
                <p className="mt-1 text-zinc-600 dark:text-zinc-400">
                    預覽依目前資料重選來源。{period?.custom?"跨日範圍僅供預覽，每日彙整只處理單日。":period&&<>
                        <Link prefetch={false} className={ui.link+" underline underline-offset-2"} href={dayHref(period.from,condition)}>同日議題</Link>
                        {media?.length===0?"仍可能有引用。":"實際引用的來源可能不同。"}
                    </>}
                </p>
                {data.omitted>0&&<p>符合來源條件的頻道中，有 {count(data.omitted)} 個未納入預覽。</p>}
                <details>
                    <summary className={ui.link+" min-h-11 cursor-pointer py-2.5 font-medium"}>預覽如何選取來源與組合提示詞</summary>
                    <div className="text-zinc-600 dark:text-zinc-400">
                        <ul className="list-disc space-y-1 pl-5">
                            <li>{count(data.sourceCount)} 個頻道符合來源條件，最多取 {count(data.sourceLimit)} 個。</li>
                            <li>每個頻道取期間相符、本站自動產生的最新一份{typeName}摘要。</li>
                            <li>事件至少須引用 {condition==="all"?2:1} 支影片。</li>
                        </ul>
                        <details>
                            <summary className={ui.link+" min-h-11 cursor-pointer py-2.5 font-medium"}>模型輸出的要求</summary>
                            <p>每個議題須有 2 至 6 家媒體報導，每家限選 1 則{data.bounds&&`，要求模型產出 ${data.bounds.min}–${data.bounds.max} 個議題`}。預覽不會呼叫模型或寫入資料。</p>
                        </details>
                    </div>
                </details>
            </section>
            <PromptDetails data={data} filters={filters} omitted={omitted}/>
            {media&&(media.length>0||omitted.length>0)&&<section className="space-y-3" aria-labelledby="prompt-media">
                <h2 className="text-base font-semibold" id="prompt-media">媒體事件來源</h2>
                {media.map(m=><Media key={`${m.channelId}-${m.sourcePk}`} media={m}/>)}
                {omitted.length>0&&<Omitted media={omitted} checks={data.sourceChecks} sourceCount={data.sourceCount} condition={conditionLabel(condition)}/>}
            </section>}
    </>;
    return <>
        <Heading title={title} meta={meta} lead={<>{period?period.from===period.to?"取材整日":`取材 ${period.from} 至 ${period.to} 整日`:"取材期間未提供"} · 預覽於 {dateTime(meta.requestedAt)}（台北時間）</>}/>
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
                    <button className={ui.primary+" max-sm:w-full"} type="submit">套用</button>
                </form>
            </>}
            {/* What the published topics cite leads. A custom range has no published counterpart, so its simulation is the page. */}
            {period&&!period.custom&&media?<Held>
                <PromptDailyComparison date={period.from} condition={condition} conditionLabel={conditionLabel(condition)} typeName={typeName}
                    sourceCount={data.sourceCount} media={media} omittedMedia={omitted} sourceChecks={data.sourceChecks}>{simulation}</PromptDailyComparison>
            </Held>:simulation}
        </div>
        <ReportMethod path={path} meta={meta} notes={[
            ...data.notes,
            "媒體事件來源取自提示詞。依各事件引用影片數合計由多到少排列，同一影片在不同事件可重複計入。每則事件最多列 8 個關鍵字。",
            "「全部」條件只納入引用至少 2 支影片的事件。其他條件至少須引用 1 支影片。事件名稱須在該份摘要中唯一，並附描述和格式正確的影片編號。無符合事件、缺少媒體名稱、名稱重複或摘要無法解析的媒體列在最後，註明未納入的原因。超過上限的媒體只計數。",
            "逐頻道對照按頻道編號配對兩次各自讀取的資料，只列出議題引用過的頻道與本次預覽讀到的頻道。來源條件依序檢查，只列第一個未通過的條件，後面的條件不判定。順序是摘要日期、類型、產生者（是否由本站自動產生）、刪除狀態、頻道分類、頻道上限、頻道名稱、摘要格式、事件內容。",
            "日期以台北時間計。填入開始日期與結束日期可預覽自訂期間（最多 31 天），讀取區間正好是開始日期 00:00:00 至結束日期 23:59:59 的頻道摘要（週或累計等資料類型）；前後日切換回到單日並保留目前條件。",
        ]}/>
    </>;
}
