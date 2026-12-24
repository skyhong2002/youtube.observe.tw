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

export interface PublishedChannel {channelId:number;title:string;references:number;events:{key:string;event:string;record:number|null;references:number}[]}
/** The events the day's topics cite, by channel, most citations first. An event shared by two topics is listed once. */
export function publishedSources(daily:Pick<AiDaysData,"rows">):PublishedChannel[]{
    const channels=new Map<number,PublishedChannel>();
    for(const e of daily.rows.flatMap(topic=>topic.evidence)){
        if(e.channelId<=0)continue;
        const channel=channels.get(e.channelId)??{channelId:e.channelId,title:e.channelTitle,references:0,events:[]};
        channels.set(e.channelId,channel);
        const key=JSON.stringify([e.source.id,e.source.itemIndex??null,e.event]);
        if(channel.events.some(item=>item.key===key))continue;
        const references=e.videoIds.length+(e.withheldVideoReferenceCount??0)+(e.invalidReferenceCount??0);
        channel.events.push({key,event:e.event,record:e.source.id>0?e.source.id:null,references});channel.references+=references;
    }
    return [...channels.values()].sort((a,b)=>b.references-a.references||a.channelId-b.channelId);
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
    missing_title:"頻道沒有名稱。",
    duplicate_title:"與其他頻道同名，無法分辨是哪一個。",
    invalid_result:"摘要內容無法讀取。",
    no_qualifying_events:"沒有事件同時符合格式與影片引用門檻。未記錄是哪一項不符。",
};
export const omissionReason=(reason:string)=>OMISSIONS[reason]??`未納入，原因代碼 ${reason}。`;

const STEPS:Record<PromptSourceStep,string>={
    period:"摘要日期",data_type:"摘要類型",producer:"產生者",active:"刪除狀態",condition:"頻道分類",source_limit:"頻道上限",
    title:"頻道名稱",unique_title:"頻道名稱不重複",payload:"摘要格式",events:"事件數",event_name:"事件名稱",event_unique:"事件名稱不重複",
    event_description:"事件描述",event_video_ids:"影片編號格式",event_videos:"影片引用數",
};
/** The stored field each step reads, for checking the reason against the data. */
const FIELDS:Partial<Record<PromptSourceStep,string>>={
    period:"date_from、date_to",data_type:"data_type",producer:"user_token",active:"del_flag",condition:"tags",
};
/** A step added by a newer API keeps its code instead of being guessed. */
const stepName=(step:PromptSourceStep)=>STEPS[step]??step;
const TYPES:Record<string,string>={oneday:"單日",todate:"累計",week:"每週"};
const typeName=(type:string)=>TYPES[type]??type;
/** The categories the conditions select on; 5 and 6 only exclude a channel from 較無偏. */
const CATEGORIES:Record<number,string>={3:"泛藍",4:"泛綠",5:"分類 #5",6:"分類 #6",31:"財經",41:"世界"};

/** `reason` is the plain sentence shown first; the rest is the evidence behind it. */
export interface FailedStep {name:string;code:string;reason:string;required:string;actual:string}
/** The first unmet condition with the required and stored values; null when every condition holds. */
export function failedStep(check:PromptSourceCheck,{required}:PromptSourceChecks,sourceCount:number,conditionLabel:string):FailedStep|null{
    const {failed,records,events,conditionTags}=check;
    if(!failed)return null;
    const type=typeName(required.dataType),categories=(conditionTags??[]).flatMap(id=>CATEGORIES[id]??[]);
    const category=!conditionTags?"沒有分類資料":categories.length?`屬於${categories.join("、")}`:`沒有「${conditionLabel}」分類`;
    const values:Partial<Record<PromptSourceStep,[string,string,string]>>={
        period:["起訖正好是這一天的摘要","0 筆","沒有起訖正好是這一天的摘要"],
        data_type:[`${type}摘要`,`只有${records?.dataTypes.map(typeName).join("、")}摘要`,`沒有${type}摘要，只有${records?.dataTypes.map(typeName).join("、")}摘要`],
        producer:[`系統（${required.producer}）產生`,`${count(records?.dataType)} 筆${type}摘要都不是系統產生`,`摘要來源不是本站自動產生（${count(records?.dataType)} 筆${type}摘要都不是）`],
        active:["未刪除的摘要",`${count(records?.producer)} 筆都已刪除`,`摘要已刪除（${count(records?.producer)} 筆）`],
        condition:[required.condition==="neutral"?"沒有泛藍、泛綠、財經或世界等分類":`屬於「${conditionLabel}」分類`,
            category,`頻道分類不符「${conditionLabel}」條件，${category}`],
        source_limit:[`排在最新 ${count(required.sourceLimit)} 個頻道內`,`共 ${count(sourceCount)} 個頻道符合，此頻道排在後面`,`超出頻道上限：只取最新 ${count(required.sourceLimit)} 個，此頻道排在後面`],
        title:["有名稱","空白","頻道沒有名稱"],
        unique_title:["不與其他頻道同名","有同名頻道","與其他頻道同名，無法分辨是哪一個"],
        payload:["可解析的事件清單","無法解析","摘要內容無法讀取"],
        events:["至少 1 則事件","0 則","摘要裡沒有事件"],
        event_name:["事件有名稱",`${count(events?.total)} 則都沒有名稱`,`${count(events?.total)} 則事件都沒有名稱`],
        event_unique:["名稱在同一份摘要中不重複",`${count(events?.named)} 則都與其他事件同名`,`${count(events?.named)} 則事件都與同份摘要的其他事件同名`],
        event_description:["事件附描述",`${count(events?.unique)} 則都沒有描述`,`${count(events?.unique)} 則事件都沒有描述`],
        event_video_ids:["影片編號格式都正確",`${count(events?.described)} 則都有缺漏或格式不符`,`${count(events?.described)} 則事件的影片編號都有缺漏或格式不符`],
        event_videos:[`單則至少引用 ${count(required.minimumVideos)} 支影片`,`單則最多 ${count(events?.maxVideos)} 支`,`單則事件最多引用 ${count(events?.maxVideos)} 支影片，未達 ${count(required.minimumVideos)} 支`],
    };
    const [need,actual,reason]=values[failed]??["未說明","未說明",`沒有通過新增的來源條件「${failed}」`];
    return {name:stepName(failed),code:FIELDS[failed]?`${failed}，欄位 ${FIELDS[failed]}`:failed,reason,required:need,actual};
}
export const passedSteps=(check:PromptSourceCheck)=>check.passed.map(stepName).join("、");

/** What could not be read, never a likely cause; `code` names the response field behind it. */
const UNKNOWN={
    missing:{reason:"這次沒有取得各頻道的檢查結果。",code:"API 回應沒有 sourceChecks 欄位"},
    unavailable:{reason:"這次讀不到各頻道的摘要紀錄。",code:"sourceChecks.status 為 unavailable"},
    truncated:{reason:"當日頻道超過檢查上限，清單未含此頻道。",code:"sourceChecks.truncated 為 true"},
    changed:{reason:"讀取期間資料有變動，沒有列出未通過的條件。",code:"sourceChecks 的 failed 為空"},
};
export const unknownCheck=(check:{unknown:keyof typeof UNKNOWN})=>UNKNOWN[check.unknown];
