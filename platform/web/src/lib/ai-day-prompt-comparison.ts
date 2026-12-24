import type {PromptSourceCheck,PromptSourceChecks,PromptSourceStep} from "../../../api/src/contracts";
import type {AiDaysData} from "./api";
import type {OmittedMedia,PromptMedia} from "./ai-day-prompt-preview";
import {count} from "./format";

/** A channel's citations in the day's topics. Channels that were read but never cited are only
 * counted by the daily API, so they cannot get a row of their own. */
export interface DailyCitation {
    recordIds:string[];
    events:number;
    references:number;
    /** Whether the summary has an event over the daily threshold; null when the API cannot tell. */
    qualified:boolean|null;
}
/** Where the planner's own steps left the channel. `unselected`: no row passed its source query.
 * `unlisted`: sources beyond the cap exist but are not named, so it may be one of those. */
export type PromptOutcome=
    |{state:"included";recordId:string;events:number;references:number}
    |{state:"omitted";recordId:string;reason:string}
    |{state:"unselected"}
    |{state:"unlisted"};
export interface ComparedChannel {
    channelId:number;
    title:string;
    daily:DailyCitation|null;
    prompt:PromptOutcome;
    check:ChannelCheck;
}
/** The API's own answer for one channel, or why the response cannot give one. */
export type ChannelCheck=PromptSourceCheck|{unknown:"missing"|"unavailable"|"truncated"|"changed"};
export interface PromptComparison {
    channels:ComparedChannel[];
    /** Channels the daily page read without citing any of their events; their names are not given. */
    uncited:number;
    /** Media names in the topics that match no channel summary. */
    unresolved:number;
}
export interface PromptSelection {
    condition:string;
    sourceCount:number;
    media:PromptMedia[];
    omittedMedia:OmittedMedia[];
    /** Absent from APIs older than the field. */
    sourceChecks?:PromptSourceChecks;
}

export function channelCheck(channelId:number,checks:PromptSourceChecks|undefined):ChannelCheck{
    if(!checks)return {unknown:"missing"};
    const check=checks.channels.find(c=>c.channelId===channelId);
    if(check)return check.included||check.failed?check:{unknown:"changed"};
    if(checks.status!=="complete")return {unknown:"unavailable"};
    if(checks.truncated)return {unknown:"truncated"};
    // A complete list holds every channel with a summary for exactly this day.
    return {channelId,title:null,included:false,passed:[],failed:"period",records:{period:0,dataType:0,producer:0,active:0,dataTypes:[]},conditionTags:null,events:null};
}

/** Match both selections by channel ID, never by title. Uses only what the two responses state. */
export function comparePrompt(daily:AiDaysData,selection:PromptSelection):PromptComparison{
    const {condition,sourceCount,media,omittedMedia}=selection;
    const evidence=daily.rows.flatMap(topic=>topic.evidence).filter(e=>e.channelId>0);
    const cited=new Map<number,{title:string;records:Set<string>;events:Map<string,number>}>();
    for(const e of evidence){
        let channel=cited.get(e.channelId);
        if(!channel)cited.set(e.channelId,channel={title:e.channelTitle,records:new Set(),events:new Map()});
        if(e.source.id>0)channel.records.add(String(e.source.id));
        // Two topics may cite one event: count it once, as the daily statistics do.
        const key=JSON.stringify([e.source.id,e.source.itemIndex??null,e.event]);
        channel.events.set(key,e.videoIds.length+(e.withheldVideoReferenceCount??0)+(e.invalidReferenceCount??0));
    }
    const minimum=condition==="all"?2:0;
    const passes=(events:Map<string,number>)=>[...events.values()].some(n=>n>=minimum);
    // An uncited event may be the one over the threshold. Only when the day's total is already
    // reached by the cited events is every other channel known to have none.
    const settled=daily.sourceStats?.channelsWithEvents===[...cited.values()].filter(c=>passes(c.events)).length;

    const outcomes=new Map<number,PromptOutcome>();
    for(const m of media)outcomes.set(m.channelId,{state:"included",recordId:m.sourcePk,events:m.events.length,references:m.videoCount});
    for(const m of omittedMedia)outcomes.set(m.channelId,{state:"omitted",recordId:m.sourcePk,reason:m.reason});
    const missing:PromptOutcome={state:sourceCount>outcomes.size?"unlisted":"unselected"};

    const current=new Map([...media,...omittedMedia].map(m=>[m.channelId,m.title]));
    const channels=[...new Set([...cited.keys(),...outcomes.keys()])].map((channelId):ComparedChannel=>{
        const c=cited.get(channelId);
        return {
            channelId,
            title:current.get(channelId)||c?.title||`頻道 ${channelId}`,
            daily:c?{
                recordIds:[...c.records],
                events:c.events.size,
                references:[...c.events.values()].reduce((a,b)=>a+b,0),
                qualified:passes(c.events)?true:settled?false:null,
            }:null,
            prompt:outcomes.get(channelId)??missing,
            check:channelCheck(channelId,selection.sourceChecks),
        };
    });
    // Differences first: a channel both sides use needs no explanation.
    const rank=({daily,prompt}:ComparedChannel)=>prompt.state==="included"?(daily?2:1):daily?0:1;
    channels.sort((a,b)=>rank(a)-rank(b));
    const read=daily.sourceStats?.channels??daily.sourceChannels;
    return {
        channels,
        uncited:Math.max(0,read-cited.size),
        unresolved:new Set(daily.rows.flatMap(t=>t.unresolvedReferences.map(r=>r.channelTitle))).size,
    };
}

/** The planner checks names, then parses the summary, then its events; each code is one of those steps. */
const OMISSIONS:Record<string,string>={
    missing_title:"名稱檢查未通過，頻道沒有名稱。",
    duplicate_title:"名稱檢查未通過，與其他頻道同名，無法唯一對應。",
    invalid_result:"摘要無法解析。",
    no_qualifying_events:"事件檢查未通過，沒有事件同時符合格式與引用門檻。未記錄是哪一項不符。",
};
export const omissionReason=(reason:string)=>OMISSIONS[reason]??`未納入，原因代碼 ${reason}。`;

const STEPS:Record<PromptSourceStep,string>={
    period:"摘要日期",data_type:"摘要類型",producer:"產生者",active:"刪除狀態",condition:"頻道分類",source_limit:"頻道上限",
    title:"頻道名稱",unique_title:"頻道名稱不重複",payload:"摘要格式",events:"事件數",event_name:"事件名稱",event_unique:"事件名稱不重複",
    event_description:"事件描述",event_video_ids:"影片編號格式",event_videos:"影片引用數",
};
/** A step added by a newer API keeps its code instead of being guessed. */
const stepName=(step:PromptSourceStep)=>STEPS[step]??step;
const TYPES:Record<string,string>={oneday:"單日",todate:"累計",week:"每週"};
const typeName=(type:string)=>TYPES[type]??type;
/** The categories the conditions select on; 5 and 6 only exclude a channel from 較無偏. */
const CATEGORIES:Record<number,string>={3:"泛藍",4:"泛綠",5:"分類 #5",6:"分類 #6",31:"財經",41:"世界"};

export interface FailedStep {name:string;required:string;actual:string}
/** The first unmet condition with the required and stored values; null when every condition holds. */
export function failedStep(check:PromptSourceCheck,{required}:PromptSourceChecks,sourceCount:number,conditionLabel:string):FailedStep|null{
    const {failed,records,events,conditionTags}=check;
    if(!failed)return null;
    const type=typeName(required.dataType),categories=(conditionTags??[]).flatMap(id=>CATEGORIES[id]??[]);
    const values:Partial<Record<PromptSourceStep,[string,string]>>={
        period:["起訖正好是這一天的摘要","0 筆"],
        data_type:[`${type}摘要`,`只有${records?.dataTypes.map(typeName).join("、")}摘要`],
        producer:[`系統（${required.producer}）產生`,`${count(records?.dataType)} 筆${type}摘要都不是系統產生`],
        active:["未刪除的摘要",`${count(records?.producer)} 筆都已刪除`],
        condition:[required.condition==="neutral"?"沒有泛藍、泛綠、財經或世界等分類":`屬於「${conditionLabel}」分類`,
            !conditionTags?"沒有分類資料":categories.length?`屬於${categories.join("、")}`:`沒有「${conditionLabel}」分類`],
        source_limit:[`排在最新 ${count(required.sourceLimit)} 個頻道內`,`共 ${count(sourceCount)} 個頻道符合，此頻道排在後面`],
        title:["有名稱","空白"],
        unique_title:["不與其他頻道同名","有同名頻道"],
        payload:["可解析的事件清單","無法解析"],
        events:["至少 1 則事件","0 則"],
        event_name:["事件有名稱",`${count(events?.total)} 則都沒有名稱`],
        event_unique:["名稱在同一份摘要中不重複",`${count(events?.named)} 則都與其他事件同名`],
        event_description:["事件附描述",`${count(events?.unique)} 則都沒有描述`],
        event_video_ids:["影片編號格式都正確",`${count(events?.described)} 則都有缺漏或格式不符`],
        event_videos:[`單則至少引用 ${count(required.minimumVideos)} 支影片`,`單則最多 ${count(events?.maxVideos)} 支`],
    };
    const [need,actual]=values[failed]??["未說明","未說明"];
    return {name:stepName(failed),required:need,actual};
}
export const passedSteps=(check:PromptSourceCheck)=>check.passed.map(stepName).join("、");

/** Names the response field that is missing, never a likely cause. */
const UNKNOWN={
    missing:"API 回應沒有 sourceChecks 欄位。",
    unavailable:"這次讀不到各頻道的摘要紀錄（sourceChecks.status 為 unavailable）。",
    truncated:"當日頻道超過檢查上限，清單未含此頻道（sourceChecks.truncated）。",
    changed:"讀取期間資料有變動，sourceChecks 沒有未通過的條件（failed 為空）。",
};
export const unknownCheck=(check:{unknown:keyof typeof UNKNOWN})=>UNKNOWN[check.unknown];
