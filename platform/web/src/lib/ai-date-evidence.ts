import type {AiDaysData,Search} from "./api";
import type {ReportData} from "./report-contract";
import {RECOVERY_BUDGET_MS,type ReadApi} from "../components/people/observation-recovery";
import {cellText,pageHref,shiftDate} from "./ai-hours-board";
import {rangeDays} from "./ai-periods-board";

/** An empty AI report asking which other date it can offer, with the conditions to keep. */
export type AiDateQuery =
    | {kind:"days";condition:string;date:string|null;type?:string}
    | {kind:"hours";condition:string;date:string|null;path:string;search:Search}
    | {kind:"periods";condition:string;from:string;to:string;month:string|null;path:string;search:Search}
    | {kind:"channel";channelId:string;from:string|null;to:string|null;days:number};

/** `confirmed`: this same report returned rows for the period. `daily`: only the daily topics
 * page did, so the reader is sent there and nothing is promised about the empty report. */
export interface AiDateEvidence {status:"confirmed"|"daily";period:string;detail:string;href:string}

export const isDay=(value:unknown):value is string=>typeof value==="string"
    &&/^\d{4}-\d{2}-\d{2}$/.test(value)&&new Date(value+"T00:00:00Z").toJSON()?.startsWith(value)===true;
export const dayRange=(from:string,to:string)=>from===to?to:`${from} 至 ${to}`;
export const dayHref=(date:string,condition:string,type?:string)=>`/ai/days/${date}${condition==="all"?"":"/"+encodeURIComponent(condition)}${type?"?type="+encodeURIComponent(type):""}`;
/** A channel's daily page for another date. The source ID, event and snapshot of the page being
 * left belong to one stored record, so they are never carried over. */
export const channelDayHref=(channelId:string,date:string,days=1)=>`/channels/${channelId}/ai/days?date=${date}${days>1?`&days=${days}`:""}`;

async function rowsOf<T>(read:ReadApi,path:string,search:Search):Promise<T|null>{
    const result=await read<T>(path,search,{optional:true});
    return result.ok?result.response.data:null;
}
const text=(value:Search[string])=>typeof value==="string"&&value?value:undefined;

/** The newest day the daily topics page itself would open for this condition. */
async function dailyDate(read:ReadApi,condition:string,type?:string):Promise<AiDateEvidence&{date:string}|null>{
    const daily=await rowsOf<AiDaysData>(read,"ai/days",{condition:condition==="all"?undefined:condition,type});
    if(!daily||!isDay(daily.date)||!daily.rows?.length)return null;
    return {status:"daily",date:daily.date,period:daily.date,detail:`${daily.rows.length} 個每日議題`,href:dayHref(daily.date,condition,type)};
}
async function lookup(read:ReadApi,q:AiDateQuery):Promise<AiDateEvidence|null>{
    if(q.kind==="channel"){
        const data=await rowsOf<ReportData&{period?:{to?:string|null}}>(read,`channels/${q.channelId}/ai/days`,{limit:"1"}),date=data?.period?.to;
        if(!data?.total||!isDay(date)||(q.from&&q.to&&date>=q.from&&date<=q.to))return null;
        return {status:"confirmed",period:date,detail:`${data.total} 則頻道事件`,href:channelDayHref(q.channelId,date,q.days)};
    }
    if(q.kind==="days"){
        const found=await dailyDate(read,q.condition,q.type);
        return found&&found.date!==q.date?{...found,status:"confirmed"}:null;
    }
    const kept={condition:q.condition==="all"?undefined:q.condition,type:text(q.search.type)};
    if(q.kind==="hours"){
        // Without a requested date the page already opened the newest one; asking again changes nothing.
        if(text(q.search.date)){
            const data=await rowsOf<ReportData>(read,"ai/hours",{...kept,limit:"1"}),date=data?.filters?.find(f=>f.key==="date")?.value;
            if(data?.total&&isDay(date)&&date!==q.date)return {status:"confirmed",period:date,detail:`${data.total} 個每小時議題`,href:pageHref(q.path,q.search,{date})};
        }
        return dailyDate(read,q.condition);
    }
    const daily=await dailyDate(read,q.condition);
    if(!daily||(daily.date>=q.from&&daily.date<=q.to))return daily;
    // Same length, ending on a real day; the period report must return rows itself before it is offered.
    const range=q.month?{month:daily.date.slice(0,7),from:null,to:null}
        :{month:null,from:shiftDate(daily.date,1-Math.min(62,Math.max(1,rangeDays(q.from,q.to)))),to:daily.date};
    const search=Object.fromEntries(Object.entries({...kept,...range}).filter(([,value])=>value)) as Search;
    const data=await rowsOf<ReportData>(read,"ai/periods",{...search,limit:"200"});
    if(!data?.total||!Array.isArray(data.rows))return daily;
    const dates=new Set(data.rows.map(row=>cellText(row.date)).filter(isDay));
    return {status:"confirmed",period:range.month??dayRange(range.from!,range.to!),href:pageHref(q.path,q.search,range),
        detail:`${data.total} 個事件${data.rows.length===data.total?`，${dates.size} 天有每日議題`:""}`};
}
/** At most two bounded reads, and never an answer that was not in one of them. */
export async function findAiDate(read:ReadApi,query:AiDateQuery,budget=RECOVERY_BUDGET_MS):Promise<AiDateEvidence|null>{
    let timer:ReturnType<typeof setTimeout>|undefined;
    const expired=new Promise<null>(resolve=>{timer=setTimeout(resolve,budget,null);});
    try{return await Promise.race([expired,lookup(read,query)]);}
    catch{return null;}
    finally{clearTimeout(timer);}
}
