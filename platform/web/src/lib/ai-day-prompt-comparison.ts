import type {AiDaysData} from "./api";
import type {OmittedMedia,PromptMedia} from "./ai-day-prompt-preview";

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
}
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
