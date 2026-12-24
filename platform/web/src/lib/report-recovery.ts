import type {ApiResponse, ReportMeta, Search} from "./api";
import type {ReportData} from "./report-contract";
import {count,first as firstValue} from "./format";
import {queryString} from "./query-string";
import {RECOVERY_BUDGET_MS, type ReadApi} from "../components/people/observation-recovery";
import {cityWindow, mayorDay as shift} from "../components/mayor-dates";
import {decodeReportSegments} from "./routes";

type Report = ApiResponse<ReportData>;
type Coverage = ReportMeta["coverage"];
export const dayReport = (path:string) => /^\/(?:tags(?:\/\d+)?|keywords\/[^/]+)\/days$/.test(path);
export const dateAxis = (data:ReportData) => data.sections?.find(s=>s.key==="daily-metrics")?.rows;
const matrix = (data:ReportData) => data.sections?.find(s=>s.key==="rank-matrix")?.rows;
const field = (data:ReportData,key:string) => data.filters?.find(f=>f.key===key)?.value;
const day = (date:unknown):date is string => typeof date==="string" && shift(date,0)===date;
const period = (from:string,to:string) => from===to ? to : from+" 至 "+to;

// The gateway allows 15 s including the primary read (up to 12 s). No retries.
// A second window is only useful after a verified miss. Share one deadline
// across both reads and skip the follow-up when little time remains.
function followUpTime(budget:number) {
    const end=performance.now()+budget;
    return () => {
        const left=Math.floor(end-performance.now());
        return left>=500 ? left : 0;
    };
}
/** Null is a timeout, undefined any other failure. Neither says anything about the data. */
async function readWithin<T>(read:ReadApi,path:string,search:Search,budget:number) {
    let timer:ReturnType<typeof setTimeout>|undefined;
    try {
        const result=await Promise.race([
            read<T>(path,search,{optional:true}),
            new Promise<null>(resolve=>{timer=setTimeout(resolve,budget,null);}),
        ]);
        if (result===null || (!result.ok && (result.status===408 || result.status===504))) return null;
        if (result.ok) return result.response;
    } catch {
        // Optional evidence must never take down the original report.
    } finally { clearTimeout(timer); }
}
async function probe(read:ReadApi,path:string,search:Search,budget=RECOVERY_BUDGET_MS) {
    const response=await readWithin<ReportData>(read,path,search,budget);
    if (!response) return response;
    try {
        const {data,meta}=response;
        if (!meta?.coverage || !Array.isArray(data?.rows) || !Array.isArray(data.columns) ||
            !Number.isSafeInteger(data.total) || data.total<data.rows.length || (data.offset!==0 && search.offset===undefined) ||
            data.rows.some(row=>!row) || data.sections?.some(s=>!Array.isArray(s.rows) || s.rows.some(row=>!row)) ||
            data.series?.some(s=>!Array.isArray(s.points) || s.points.some(p=>!p)) ||
            data.filters?.some(f=>!f) || data.metrics?.some(m=>!m)) return;
        return response;
    } catch {
        // A malformed payload is no evidence either.
    }
}

/** One condition dropped from an empty list. `count` stays undefined when it could not be checked. */
export type Relaxation = {label:string; drop:Search; count?:number};
export const MAX_RELAXATIONS=3;
/** Counts what each single change would list. The reads run in parallel under one deadline. */
export async function relaxedCounts(read:ReadApi,apiPath:string,search:Search,changes:Relaxation[],budget=RECOVERY_BUDGET_MS) {
    return Promise.all(changes.slice(0,MAX_RELAXATIONS).map(async change=>{
        const found=await readWithin<{rows?:unknown;total?:unknown}>(read,apiPath,
            {...search,...change.drop,offset:undefined,limit:"1"},budget);
        const {rows,total}=found?.data ?? {};
        const valid=Array.isArray(rows) && typeof total==="number" && Number.isSafeInteger(total) &&
            total>=rows.length && (total===0)===(rows.length===0);
        return {...change,count:valid?total:undefined};
    }));
}

/** Whether a sibling list has anything to show; undefined when that could not be checked. */
export async function hasRows(read:ReadApi,apiPath:string,search:Search,budget=RECOVERY_BUDGET_MS) {
    const rows=(await readWithin<{rows?:unknown}>(read,apiPath,{...search,limit:"1"},budget))?.data?.rows;
    return Array.isArray(rows) ? rows.length>0 : undefined;
}

// The two top-31 sets can differ. Never sort the difference matrix locally or
// splice a second ranking into the first report's filters, notes or detail page.
export async function preferredRanking(read:ReadApi,apiPath:string,search:Search,original:Report,budget?:number) {
    if (!dayReport("/"+apiPath) || search.diff!==undefined || original.meta.coverage.appliedDiff!==true) return;
    const days=dateAxis(original.data);
    if (!days?.length || !days.some(d=>d.status==="available") || days.every(d=>d.status==="available")
        || !matrix(original.data)?.length) return;
    const raw=await probe(read,apiPath,{...search,diff:"0"},budget);
    if (!raw) return null;
    const {data,meta}=raw, axis=dateAxis(data), ranks=matrix(data);
    if (meta.coverage.appliedDiff!==false || meta.coverage.requestedDiff!==false ||
        meta.coverage.comparableLineage!==true || meta.coverage.source!==original.meta.coverage.source ||
        field(data,"diff")!=="0" || field(data,"type")!==field(original.data,"type") ||
        data.offset!==original.data.offset || data.limit!==original.data.limit || data.total!==original.data.total ||
        !ranks?.length || !axis || days.length!==axis.length ||
        !days.every((d,i)=>day(d.date) && d.date===axis[i].date && d.status===axis[i].status) ||
        data.rows.length!==original.data.rows.length ||
        data.rows.some(r=>!Number.isFinite(r.dailyValue) || r.dailyValue!==r.value)) return null;
    // Check the unpaginated matrix independently, including an empty detail page.
    for (const {date} of axis) {
        if (!day(date)) return null;
        for (const rank of ranks) {
            const cell=rank[date];
            if (cell!=null && (typeof cell!=="object" || typeof cell.detail!=="string" ||
                !cell.detail.startsWith("當日 "))) return null;
        }
    }
    return raw;
}

// Only provide a new, unchecked range after a complete negative result.
// Null is reserved for the deadline. A failed or mismatched read proves nothing.
export type Alternative = {href:string; range:string; note:string; evidence?:string; unchecked?:boolean; peakDay?:{date:string;href:string}};
const unconfirmed=(result:Report|null|undefined,range:string)=>range+(result===null?" 查詢逾時，無法確認。":" 未取得完整且相符的結果，無法確認。");
const finite=(value:unknown):value is number=>typeof value==="number" && Number.isFinite(value);
function rangeQuery(search:Search,from:string,to:string) {
    return {...search,date:undefined,days:undefined,today:undefined,offset:undefined,from,to};
}
function matches(c:Coverage,from:string,to:string) {
    return c.from===from && c.to===to;
}

export async function otherRanking(read:ReadApi,path:string,search:Search,data:ReportData,budget=RECOVERY_BUDGET_MS):Promise<Alternative|undefined> {
    const first=dateAxis(data)?.[0]?.date;
    if (!day(first)) return;
    const remaining=followUpTime(budget);
    const from=shift(first,-14), to=shift(first,-1), start=shift(first,-30),end=shift(first,-15);
    if (!from || !to || !start || !end) return;
    const nearby=await rankingWindow(read,path,search,data,from,to,14,budget);
    if (!nearby.empty) return nearby;
    const left=remaining();
    if (!path.startsWith("/keywords/") || !nearby.missing || !left)
        return {href:path+queryString(rangeQuery(search,start,end)),range:period(start,end),note:nearby.note,unchecked:true};
    const older=await rankingWindow(read,path,search,data,start,end,16,left);
    const note=older.missing
        ? `已核對 ${period(start,to)}，前 30 天都沒有可用的詞彙排行。可在「篩選條件」自訂日期。`
        : older.evidence ? older.note+nearby.note : nearby.note+older.note;
    const earlier=shift(first,-60),until=shift(first,-31);
    if (older.empty && earlier && until)
        return {href:path+queryString(rangeQuery(search,earlier,until)),range:period(earlier,until),note,unchecked:true};
    return {...older,note};
}

async function rankingWindow(read:ReadApi,path:string,search:Search,data:ReportData,from:string,to:string,days:number,
    budget:number):Promise<Alternative & {empty?:boolean; missing?:boolean}> {
    const query=rangeQuery(search,from,to);
    const found=await probe(read,path.slice(1),{...query,limit:"1"},budget);
    // A date with totals but no ranked terms is not evidence of a ranking.
    // Keep the whole checked range because the divisor and even the source
    // (published cache vs. computed evidence) can change with the boundaries.
    const axis=found && dateAxis(found.data), row=found?.data.rows[0];
    const range=period(from,to), href=path+queryString(query);
    const ranks=found && matrix(found.data);
    const diff=field(data,"diff"),type=field(data,"type");
    if (found && ranks && axis?.length===days && axis.every((d,i)=>d.date===shift(from,i) &&
        ["available","unavailable","withheld","malformed-terms"].includes(String(d.status))) &&
        type && field(found.data,"type")===type && (diff==="1" || diff==="0") && field(found.data,"diff")===diff) {
        const available=axis.filter(d=>d.status==="available");
        const note=`已核對 ${range}，${days} 天中 ${available.length} 天有詞彙資料，排行共 ${count(found.data.total)} 筆。`;
        const date=row?.date;
        if (row && day(date) && finite(row.dailyValue) && typeof row.term==="string" && row.term.trim()
            && available.some(d=>d.date===date) && ranks.some(rank=>{
                const cell=rank[date];
                return cell && typeof cell==="object" && cell.value===row.term;
            })) {
            // The single detail row is the earliest hit. Only the full matrix
            // can identify a later ranked day. Don't transfer the row's value.
            const latest=available.map(d=>d.date).findLast(key=>day(key) && ranks.some(rank=>{
                const cell=rank[key];
                return cell && typeof cell==="object" && typeof cell.value==="string" && cell.value.trim();
            }));
            const evidence=day(latest) && latest>date ? `期間最後排名日 ${latest}` :
                `${date} 有詞彙排名 · ${row.term} 原值 ${count(row.dailyValue)}`;
            // Pin the verified mode so a sparse result won't open in another order.
            const target=path.startsWith("/keywords/") && search.diff===undefined
                ? path+queryString({...query,diff}) : href;
            return {href:target,range,note,evidence};
        }
        if (!ranks.length && found.data.total===0)
            return {href:"",range,note,empty:true,missing:axis.every(d=>d.status==="unavailable")};
    }
    return {href,range,note:unconfirmed(found,range)};
}

const liveStart="2022-11-19";
export async function otherLive(read:ReadApi,path:string,search:Search,coverage:Coverage) {
    const {from,to}=coverage;
    if (!day(from) || !day(to) || from>to || from<liveStart) return;
    const channels=path==="/live/channels";
    const target=channels?path:path==="/live/periods"?path:"/live/days";
    // The video report accepts at most 90 days and can be expensive to decode.
    // Check only the last week of the selected interval for the separate link.
    const sampleStart=shift(to,-6)!;
    const limited=sampleStart>from;
    const videoQuery=rangeQuery(search,limited?sampleStart:from,to);
    const end=shift(from,-1)!;
    const earlier=(days:number)=>{
        const date=shift(from,-days)!;
        return date<liveStart?liveStart:date;
    };
    const start=earlier(channels?14:7);
    const query=rangeQuery(search,start,end);
    const [same,video]=await Promise.all([
        start<=end ? probe(read,target.slice(1),{...query,limit:"1"}) : undefined,
        channels ? probe(read,"live/days",{...videoQuery,limit:"1"}) : undefined,
    ]);
    function peakLink(result:Report|null|undefined,route:string,window:typeof query,next?:typeof query):Alternative {
        const range=period(window.from,window.to), href=route+queryString(window);
        const channel=route==="/live/channels";
        const row=result?.data.rows[0],date=channel?row?.peakDate:row?.date;
        if (result && matches(result.meta.coverage,window.from,window.to)) {
            const scope=channels&&!channel&&limited?"僅查詢原期間最後 7 天。":"";
            const note=scope+`已核對 ${range}，符合條件的${channel?"頻道":"影片"}共 ${count(result.data.total)} 筆。`;
            if (day(date) && date>=window.from && date<=window.to && finite(row?.peak) &&
                row.peak>0 && (!channel || result.meta.coverage.source==="stored-log-row-peaks")) {
                const peakDay=channels&&!channel ? {date,href:"/live/days"+queryString({...window,from:undefined,to:undefined,date})} : undefined;
                return {href,range,note,peakDay,evidence:date+(channel?" 有頻道峰值 ":" 有影片峰值 ")+count(row.peak)};
            }
            if (result.data.total===0 && next)
                return {href:route+queryString(next),range:period(next.from,next.to),note,unchecked:true};
            if (result.data.total===0) return {href:"",range,note};
        }
        return {href,range,note:unconfirmed(result,range)};
    }
    const earlierQuery=start>liveStart?rangeQuery(search,earlier(30),shift(start,-1)!):undefined;
    return {
        primary:start<=end?peakLink(same,target,query,earlierQuery):undefined,
        video:channels?peakLink(video,"/live/days",videoQuery,start<=end?query:undefined):undefined,
    };
}

type RangeCheck = {note:string; evidence?:string; empty?:boolean; date?:string};
// Series cover every day, independently of the detail table's page size.
// A single in-range point can confirm a value. For absence require every
// expected series, the entire calendar axis and explicit nulls throughout.
// The evidence is the latest value, or the one nearest to `around` when given.
function trendCheck(data:ReportData,from:string,to:string,days:number,expected:ReportData["series"],
    around?:{from:string;to:string}):RangeCheck {
    const series=data.series, range=period(from,to);
    const same=(s:NonNullable<ReportData["series"]>[number])=>expected?.some(e=>e.name===s.name && e.unit===s.unit);
    const points=series?.filter(same).flatMap(s=>s.points.flatMap(p=>
        day(p.time) && p.time>=from && p.time<=to && finite(p.value)
            ? [{date:p.time,value:p.value,name:s.name,unit:s.unit}] : [])) ?? [];
    const gap=(date:string)=>!around ? 0 : date<around.from ? Date.parse(around.from)-Date.parse(date)
        : Math.max(0,Date.parse(date)-Date.parse(around.to));
    const latest=points.reduce<typeof points[number]|undefined>((a,b)=>
        !a || gap(b.date)<gap(a.date) || (gap(b.date)===gap(a.date) && b.date>a.date)?b:a,undefined);
    const complete=series?.length && expected?.length===series.length && series.every((s,i)=>
        s.name===expected[i].name && s.unit===expected[i].unit && s.points.length===days &&
        s.points.every((p,i)=>p.time===shift(from,i) && (p.value===null || finite(p.value))));
    if (latest) {
        const known=new Set(points.map(p=>p.date)).size;
        return {note:`${complete?"已核對":"部分回傳"} ${range}，${known} 天有值，共 ${count(points.length)} 筆七日趨勢值。`,date:latest.date,
            evidence:`${latest.date} 有七日趨勢值 · ${latest.name} ${count(latest.value)} ${latest.unit}`};
    }
    if (complete && series) {
        return {note:`已核對 ${range}，${series.length} 組 × ${days} 天，七日趨勢有值 0 筆。`,empty:true};
    }
    const returned=series?.reduce((sum,s)=>sum+s.points.length,0)??0;
    return {note:`${range} 回傳 ${count(returned)} 筆，日期或序列不完整，無法確認整段是否有值。`};
}

export async function otherGroup(read:ReadApi,path:string,search:Search,coverage:Coverage,current:ReportData) {
    const {to,requestedDays,startBoundary}=coverage;
    if (!day(to) || startBoundary!=="exclusive" || typeof requestedDays!=="number" ||
        !Number.isInteger(requestedDays) || requestedDays<1 || requestedDays>366) return;
    // The API excludes the start boundary. Cap probes at 90 days. For a
    // longer report try a separate 30-day interval before the current one.
    const days=requestedDays<30?30:requestedDays<90?90:30;
    const end=requestedDays<90?to:shift(to,-requestedDays);
    const from=shift(end,-days);
    if (!end || !from) return;
    const query={...search,days:String(days),from,to:end,offset:undefined};
    const trend=path.endsWith("/trends");
    const found=await probe(read,path.slice(1),{...query,limit:trend?"1":"50"});
    const start=shift(from,1)!,range=period(start,end),href=path+queryString(query);
    let check:RangeCheck={note:unconfirmed(found,range)};
    if (found && matches(found.meta.coverage,from,end) && found.meta.coverage.startBoundary==="exclusive" &&
        found.meta.coverage.requestedDays===days && found.meta.coverage.metric===coverage.metric) {
        const {rows,total}=found.data;
        if (trend) check=trendCheck(found.data,start,end,days,current.series);
        else {
            const valued=rows.filter(r=>finite(r.views) || finite(r.videos));
            const row=valued[0];
            if (row && typeof row.group==="string" && current.rows.some(r=>r.group===row.group)) {
                const value=finite(row.views)?"觀看 "+count(row.views):finite(row.videos)?"影片 "+count(row.videos):"";
                check={note:`已核對 ${range}，回傳 ${rows.length} / ${total} 組，其中 ${valued.length} 組有值。`,
                    evidence:`有排行數值 · ${row.group} ${value}`};
            } else if (rows.length===total && total===current.total && rows.every((r,i)=>
                r.group===current.rows[i]?.group && r.viewsKnownDays===0 && r.videosKnownDays===0 &&
                r.views===null && r.videos===null && r.viewsMedian===null && r.videosMedian===null)) {
                check={note:`已核對 ${range}，${days} 天共 ${total} 組，排行有值 0 組。`,empty:true};
            } else {
                check={note:`${range} 回傳 ${rows.length} / ${total} 組，無法確認整段是否有值。`};
            }
        }
    }
    const earlier=shift(from,-30);
    if (check.empty && earlier)
        return {range:period(shift(earlier,1)!,from),href:path+queryString({...query,days:"30",from:earlier,to:from}),
            note:check.note,unchecked:true};
    return {range,href,...check};
}

/** One read of nearby dates (at most 90 days): the 30 before the period, and up to 30 after it while
 * they have already happened. */
function nearbyDates(points:{time:string}[]|undefined,today?:string,start?:string) {
    const first=points?.[0]?.time, last=points?.at(-1)?.time;
    if (!points || !day(first) || !day(last)) return;
    const n=points.length, before=shift(first,-30)!, from=start && before<start ? start : before;
    // Later dates join the same read only up to today and only while it stays within the cap.
    const later=day(today) && today>last ? Math.min(30,60-n,(Date.parse(today)-Date.parse(last))/86400000) : 0;
    const to=n>60 ? shift(first,-1)! : shift(last,Math.max(0,later))!;
    if (from>to) return;
    return {first,last,n,from,to,days:(Date.parse(to)-Date.parse(from))/86400000+1};
}

/** /tags/compare: values are missing only where the exact category scope has no daily cache, whatever the
 * terms. One read checks nearby dates (at most 90 days, the API's cap); a second drops the categories. */
export async function otherComparison(read:ReadApi,path:string,search:Search,data:ReportData,today?:string) {
    const near=nearbyDates(data.series?.[0]?.points,today);
    if (!near) return;
    const {first,last,n,from,to,days}=near;
    const scoped=["tagid","or","not"].some(key=>[search[key]].flat().some(Boolean));
    const check=async(query:Search,start:string,end:string,length:number)=>{
        const found=await probe(read,path.slice(1),{...rangeQuery(query,start,end),limit:"1"});
        return found ? trendCheck(found.data,start,end,length,data.series,{from:first,to:last}) : {note:unconfirmed(found,period(start,end))};
    };
    const all={...search,tagid:undefined,or:undefined,not:undefined};
    const [dates,wide]=await Promise.all([check(search,from,to,days),scoped?check(all,first,last,n):undefined]);
    const alternative=(result:RangeCheck,query:Search,start:string,end:string):Alternative=>
        ({...result,range:period(start,end),href:result.empty?"":path+queryString(rangeQuery(query,start,end))});
    return {
        // Keep the reader's period length and end it on the verified date.
        dates:dates.date ? alternative(dates,search,shift(dates.date,1-n)!,dates.date) : alternative(dates,search,from,to),
        scope:wide && alternative(wide,all,first,last),
    };
}

/** Live trends without a single value, on /live/trends/daily and /keywords/:keyword/live/trends. One read
 * covers the nearby dates. `named` gives a response the series names shown on the page. */
export async function otherLiveTrend(read:ReadApi,path:string,search:Search,data:ReportData,today?:string,
    named=(report:ReportData)=>report,budget=RECOVERY_BUDGET_MS):Promise<Alternative|undefined> {
    const daily=path==="/live/trends/daily";
    // The daily chart leaves out the end of a longer range unless the reader includes it.
    const open=daily && firstValue(search.today)!=="1";
    const near=nearbyDates(data.series?.[0]?.points,open && day(today)?shift(today,-1):today,daily?liveStart:undefined);
    if (!near) return;
    const {first,last,n,from,to,days}=near;
    const query=(start:string,end:string)=>({...rangeQuery(search,start,open && start!==end?shift(end,1)!:end),
        today:daily?search.today:undefined});
    const link=(start:string,end:string)=>({range:period(start,end),href:path+queryString(query(start,end))});
    const floor=(date:string)=>daily && date<liveStart ? liveStart : date;
    const found=await probe(read,path.slice(1),{...query(from,to),limit:"1"},budget);
    if (!found) return {...link(from,to),note:unconfirmed(found,period(from,to))};
    const check=trendCheck(named(found.data),from,to,days,data.series,{from:first,to:last});
    // Keep the reader's period length and end it on the verified date.
    if (check.date) return {...check,...link(floor(shift(check.date,1-n)!),check.date)};
    if (!check.empty) return {...check,...link(from,to)};
    const end=shift(from,-1)!;
    return daily && end<liveStart ? {note:check.note,range:period(from,to),href:""}
        : {note:check.note,...link(floor(shift(from,-30)!),end),unchecked:true};
}

/** Another report to open instead. `known`: it has something to show, has nothing, or could not be checked. */
export type Sibling = {label:string; href:string; trend?:boolean; known?:boolean};
/** One read per report, with exactly the query its link opens. */
export async function checkedSiblings(read:ReadApi,items:Sibling[],budget=RECOVERY_BUDGET_MS) {
    return Promise.all(items.slice(0,2).map(async item=>{
        const target=new URL(item.href,"https://local.invalid"), path=target.pathname.slice(1);
        const search=Object.fromEntries(target.searchParams);
        if (!item.trend) return {...item,known:await hasRows(read,path,search,budget)};
        // A trend lists its empty dates too, so only a value counts.
        const series=(await probe(read,path,{...search,limit:"1"},budget))?.data.series;
        return {...item,known:series?.length ? series.some(s=>s.points.some(p=>finite(p.value))) : undefined};
    }));
}

type CityCheck = {city:string;type:string;from:string;to:string;days:number;budget:number} &
    ({person:string;unit?:string} | {expected:ReportData["series"]});
async function cityCheck(read:ReadApi,search:Search,check:CityCheck):Promise<RangeCheck> {
    const {city,type,from,to,days,budget}=check;
    const found=await probe(read,"mayor/cities/"+encodeURIComponent(city),
        {...rangeQuery(search,from,to),city:undefined,type,limit:"1"},budget);
    if (!found || !matches(found.meta.coverage,from,to) || found.meta.coverage.metric!==type ||
        field(found.data,"type")!==type) return {note:unconfirmed(found,period(from,to))};
    // Only the named person's own series can establish their seven-day value.
    // A city trend never establishes a daily observation or a video count.
    if ("person" in check) {
        const series=found.data.series?.filter(s=>s.name===check.person);
        if (series?.length!==1 || !series[0].unit || (check.unit && series[0].unit!==check.unit))
            return {note:`${period(from,to)} 縣市趨勢未能核對此人與度量。`};
        return trendCheck({...found.data,series},from,to,days,series);
    }
    return trendCheck(found.data,from,to,days,check.expected);
}

export async function otherCity(read:ReadApi,city:string,search:Search,data:ReportData) {
    const points=data.series?.[0]?.points, first=points?.[0]?.time, type=field(data,"type");
    if (!points || !day(first) || !type) return;
    // For trends up to a month check eight weeks in one read. Leave unqueried
    // dates in the 90-day shortcut. Single-day and longer views retain the
    // 30-day check so their previous-period links do not repeat a known miss.
    const days=points.length>1 && points.length<=30 ? 56 : 30;
    const from=shift(first,-days),to=shift(first,-1);
    if (!from || !to) return;
    const check=await cityCheck(read,search,{city,type,from,to,days,expected:data.series,budget:RECOVERY_BUDGET_MS});
    return {from,to,...check};
}

/** `miss` sums up in one sentence what was fully checked and had no value. */
export type CandidateAlternative=Alternative & {checkedDate?:string; city?:boolean; miss?:string};
export async function otherCandidate(read:ReadApi,path:string,search:Search,data:ReportData,
    budget=RECOVERY_BUDGET_MS):Promise<CandidateAlternative|undefined> {
    const person=path.replace(/\/days\/\d{4}-\d{2}-\d{2}$/,"");
    const date=field(data,"date"),type=field(data,"type");
    if (!day(date) || !type) return;
    const query={...search,type,date:undefined,today:undefined,offset:undefined};
    // For a pinned day ask the person's own report for its default anchor.
    // On the default page check last week instead of repeating the first read.
    const week=shift(date,-7);
    if (!week) return;
    const target=person!==path || search.date || search.today ? person : person+"/days/"+week;
    const remaining=followUpTime(budget);
    const found=await probe(read,target.slice(1),{...query,limit:"1"},budget);
    const actual=found && field(found.data,"date");
    const range=target===person?"人物預設日期":week;
    if (!found || !day(actual) || field(found.data,"type")!==type || found.meta.coverage.metric!==type ||
        found.meta.coverage.date!==actual || (target!==person && actual!==week))
        return {href:target===person?target+queryString(query):"",range,note:unconfirmed(found,range)};
    const metric=(label:string)=>found.data.metrics?.find(m=>m.label===label)?.value;
    const daily=metric("已觀測單日量"),rolling=metric("七日已觀測原始量"),videos=metric("本頁來源影片");
    const evidence=finite(daily)?"有單日觀測 "+count(daily):
        finite(rolling)?"有七日觀測 "+count(rolling):
        finite(videos) && videos>0?"有來源影片 "+count(videos)+" 部":undefined;
    const href=person+"/days/"+actual+queryString(query);
    const anchor=target===person?"人物預設日":"上週同日";
    const note=`已核對${anchor} ${actual}，共 ${found.data.total} 筆明細。`;
    if (actual!==date && evidence) return {range:actual,href,evidence,note,checkedDate:actual};
    if (actual!==date && !(daily===null && rolling===null && videos===0))
        return {range:actual,href:actual===week?"":href,note:unconfirmed(found,actual)};
    const checked=actual===date ? note+"與本頁同日，未另查其他單日報表。"
        : `已核對${anchor} ${actual}，單日與 ${shift(actual,-6)} 至 ${actual} 七日量均無值，來源影片 0 部。`;
    const result:CandidateAlternative={range:actual,href:"",note:checked,checkedDate:actual,
        miss:actual===date?undefined:`已核對 ${shift(actual,-6)} 至 ${actual}，此人的單日與七日觀測有值 0 筆。`};
    const from=shift(date,-29), left=remaining();
    if (!left || !from || found.meta.coverage.candidateInConfiguration===false ||
        (actual===date && found.meta.coverage.candidateInConfiguration!==true)) return result;
    const parts=decodeReportSegments(person.slice(1).split("/"));
    if (!parts) return result;
    const city=parts[2], name=parts[4];
    const unit=data.filters?.find(f=>f.key==="type")?.options?.find(o=>o.value===type)?.label;
    const check=await cityCheck(read,query,{city,type,from,to:date,days:30,person:name,unit,budget:left});
    const earlier=shift(from,-30), end=shift(from,-1);
    if (check.empty && earlier && end)
        return {...result,city:true,range:period(earlier,end),href:cityWindow(city,query,earlier,end),
            note:checked+`已核對 ${period(from,date)} 的縣市趨勢，此人 30 天都缺少七日觀測值。`,
            miss:`已核對 ${period(from,date)}，此人 30 天的七日觀測有值 0 筆。`,unchecked:true};
    return {...result,city:true,miss:undefined,range:period(from,date),href:cityWindow(city,query,from,date),
        note:checked+check.note,evidence:check.evidence};
}
