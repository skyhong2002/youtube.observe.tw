import type {AiDaysData,Search} from "./api";
import type {ReportData} from "./report-contract";
import {RECOVERY_BUDGET_MS,type ReadApi} from "../components/people/observation-recovery";
import {cellText,pageHref,shiftDate,taipeiToday} from "./ai-hours-board";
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
export function dayHref(date:string,condition:string,type?:string){
    // /ai/days/{date}/prompt routes to the prompt report, not a daily condition.
    const query=new URLSearchParams();
    if(condition==="prompt")query.set("condition",condition);
    if(type)query.set("type",type);
    const suffix=condition==="all"||condition==="prompt"?"":"/"+encodeURIComponent(condition);
    return `/ai/days/${date}${suffix}${query.size?"?"+query:""}`;
}
/** A channel's daily page for another date. The source ID, event and snapshot of the page being
 * left belong to one stored record, so they are never carried over. */
export const channelDayHref=(channelId:string,date:string,days=1)=>`/channels/${channelId}/ai/days?date=${date}${days>1?`&days=${days}`:""}`;

async function rowsOf<T>(read:ReadApi,path:string,search:Search):Promise<T|null>{
    const result=await read<T>(path,search,{optional:true});
    return result.ok?result.response.data:null;
}
const text=(value:Search[string])=>typeof value==="string"&&value?value:undefined;

/** The newest day the daily topics page itself would open for this condition. */
export async function dailyDate(read:ReadApi,condition:string):Promise<AiDateEvidence&{date:string}|null>{
    const daily=await rowsOf<AiDaysData>(read,"ai/days",{condition:condition==="all"?undefined:condition});
    if(!daily||!isDay(daily.date)||!daily.rows?.length)return null;
    return {status:"daily",date:daily.date,period:daily.date,detail:`${daily.rows.length} 個每日議題`,href:dayHref(daily.date,condition)};
}
type DailyQuery = Extract<AiDateQuery,{kind:"days"|"channel"}>;
type OtherQuery = Exclude<AiDateQuery,DailyQuery>;
type ChannelResult = ReportData & {period?: {from?:string|null;to?:string|null}};
export interface AiDateChoice {period:string;detail:string;href:string;direction:"較早"|"較晚"|null}

/** Only an explicit read of the link target can establish a count. Channel insights
 * excludes todate, and the periods report cannot reproduce daily regrouping. */
async function confirmDate(read:ReadApi,q:DailyQuery,date:string):Promise<Omit<AiDateChoice,"direction">|null>{
    if(q.kind==="days"){
        const data=await rowsOf<AiDaysData>(read,"ai/days",{date,condition:q.condition==="all"?undefined:q.condition,type:q.type});
        if(data?.date!==date||data.condition!==q.condition||(q.type&&data.dataType!==q.type)
            ||data.source==="none"||!Array.isArray(data.rows)||!data.rows.length
            ||!data.rows.every(topic=>typeof topic?.title==="string"&&topic.title.trim()))return null;
        return {period:date,detail:`${data.rows.length} 個每日議題`,href:dayHref(date,q.condition,q.type)};
    }
    const from=shiftDate(date,1-q.days);
    const data=await rowsOf<ChannelResult>(read,`channels/${q.channelId}/ai/days`,{date,days:q.days>1?String(q.days):undefined});
    if(data?.period?.from!==from||data.period.to!==date||!Number.isSafeInteger(data.total)||data.total<1
        ||!Array.isArray(data.rows)||!data.rows.length||data.rows.length>data.total
        ||!data.rows.every(row=>isDay(row.date)&&row.date>=from&&row.date<=date&&cellText(row.title)))return null;
    return {period:dayRange(from,date),detail:`${data.total} 則頻道事件`,href:channelDayHref(q.channelId,date,q.days)};
}

/** One bounded page around a gap (two short ones for multi-day reports), then
 * at most two exact checks. Only if neither worked, try the default date and
 * recheck it explicitly. Never claim the scan covered every day or page. */
export async function findAiDates(read:ReadApi,q:DailyQuery,budget=RECOVERY_BUDGET_MS):Promise<AiDateChoice[]>{
    const from=q.kind==="days"?q.date:q.from,to=q.kind==="days"?q.date:q.to;
    const today=taipeiToday(),deadline=performance.now()+budget;
    const path=q.kind==="days"?"ai/days":`channels/${q.channelId}/ai/days`;
    const filters=q.kind==="days"?{condition:q.condition==="all"?undefined:q.condition,type:q.type}:{};
    const found:AiDateChoice[]=[];
    const tried=new Set<string>();
    let closed=false;
    const bounded:ReadApi=async <T>(...args:Parameters<ReadApi>)=>{
        if(closed||performance.now()>=deadline)throw new Error("Date lookup expired");
        return read<T>(...args);
    };
    const eligible=(date:unknown):date is string=>isDay(date)&&date<=today&&(!from||!to||date<from||date>to);
    async function check(date:unknown){
        if(!eligible(date)||tried.has(date))return;
        tried.add(date);
        const result=await confirmDate(bounded,q,date).catch(()=>null);
        if(result&&!closed)found.push({...result,direction:from&&to?(date<from?"較早":"較晚"):null});
    }
    async function candidates(start:string,end:string){
        if(end>today)end=today;
        if(start>end)return [];
        const report=await rowsOf<ReportData>(bounded,q.kind==="days"?"ai/periods":path,q.kind==="days"
            ?{...filters,from:start,to:end,limit:"200"}
            :{date:end,days:String(rangeDays(start,end)),limit:"200"}).catch(()=>null);
        if(!Array.isArray(report?.rows))return [];
        return report.rows.map(row=>cellText(row?.date)).filter(date=>eligible(date)&&date>=start&&date<=end);
    }
    async function lookup(){
        if(isDay(from)&&isDay(to)){
            const left=shiftDate(from,-7),right=shiftDate(to,7);
            const dates=from===to?await candidates(left,right)
                :(await Promise.all([candidates(left,shiftDate(from,-1)),candidates(shiftDate(to,1),right)])).flat();
            const sorted=[...new Set(dates)].sort();
            const before=sorted.filter(date=>date<from).reverse(),after=sorted.filter(date=>date>to);
            // Prefer one on each side. Two single days on the same side are
            // useful too, but don't offer overlapping alternatives for a week.
            const choices=from!==to||(before.length&&after.length)
                ? [before[0],after[0]] : [...before,...after].slice(0,2);
            await Promise.all(choices.map(check));
        }
        if(!found.length){
            const latest=q.kind==="days"?(await rowsOf<AiDaysData>(bounded,path,filters))?.date
                :(await rowsOf<ChannelResult>(bounded,path,{limit:"1"}))?.period?.to;
            await check(latest);
        }
    }
    let timer:ReturnType<typeof setTimeout>|undefined;
    const expired=new Promise<void>(resolve=>{timer=setTimeout(resolve,budget);});
    try{await Promise.race([expired,lookup().catch(()=>undefined)]);}
    finally{closed=true;clearTimeout(timer);}
    return found.sort((a,b)=>a.period.localeCompare(b.period));
}

async function lookup(read:ReadApi,q:OtherQuery):Promise<AiDateEvidence|null>{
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
export async function findAiDate(read:ReadApi,query:OtherQuery,budget=RECOVERY_BUDGET_MS):Promise<AiDateEvidence|null>{
    let timer:ReturnType<typeof setTimeout>|undefined;
    const expired=new Promise<null>(resolve=>{timer=setTimeout(resolve,budget,null);});
    try{return await Promise.race([expired,lookup(read,query)]);}
    catch{return null;}
    finally{clearTimeout(timer);}
}
