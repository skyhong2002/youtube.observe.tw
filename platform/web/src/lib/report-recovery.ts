import type {ApiResponse, ReportMeta, Search} from "./api";
import type {ReportData} from "./report-contract";
import {queryString} from "./query-string";
import {RECOVERY_BUDGET_MS, type ReadApi} from "../components/people/observation-recovery";
import {mayorDay as shift} from "../components/mayor-dates";

type Report = ApiResponse<ReportData>;
type Coverage = ReportMeta["coverage"];
export const dayReport = (path:string) => /^\/(?:tags(?:\/\d+)?|keywords\/[^/]+)\/days$/.test(path);
export const dateAxis = (data:ReportData) => data.sections?.find(s=>s.key==="daily-metrics")?.rows;
const matrix = (data:ReportData) => data.sections?.find(s=>s.key==="rank-matrix")?.rows;
const field = (data:ReportData,key:string) => data.filters?.find(f=>f.key===key)?.value;
const day = (date:unknown):date is string => typeof date==="string" && shift(date,0)===date;
const period = (from:string,to:string) => from===to ? to : from+" 至 "+to;

// The gateway allows 15 s including the primary read (up to 12 s). No retries.
// A page makes one optional read, or two in parallel for distinct live reports.
async function probe(read:ReadApi,path:string,search:Search,budget=RECOVERY_BUDGET_MS) {
    let timer:ReturnType<typeof setTimeout>|undefined;
    try {
        const result=await Promise.race([
            read<ReportData>(path,search,{optional:true}),
            new Promise<null>(resolve=>{timer=setTimeout(resolve,budget,null);}),
        ]);
        if (!result?.ok) return;
        const {data,meta}=result.response;
        if (!meta?.coverage || !Array.isArray(data?.rows) || !Array.isArray(data.columns) ||
            data.rows.some(row=>!row) || data.sections?.some(s=>!Array.isArray(s.rows) || s.rows.some(row=>!row)) ||
            data.series?.some(s=>!Array.isArray(s.points) || s.points.some(p=>!p)) ||
            data.filters?.some(f=>!f) || data.metrics?.some(m=>!m)) return;
        return result.response;
    } catch {
        // Optional evidence must never take down the original report.
    } finally { clearTimeout(timer); }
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

export type Alternative = {href:string; range:string; evidence?:string};
function rangeQuery(search:Search,from:string,to:string) {
    return {...search,date:undefined,days:undefined,today:undefined,offset:undefined,from,to};
}
function matches(c:Coverage,from:string,to:string) {
    return c.from===from && c.to===to;
}

export async function otherRanking(read:ReadApi,path:string,search:Search,data:ReportData) {
    const first=dateAxis(data)?.[0]?.date;
    if (!day(first)) return;
    const from=shift(first,-14), to=shift(first,-1);
    if (!from || !to) return;
    const query=rangeQuery(search,from,to);
    const found=await probe(read,path.slice(1),{...query,limit:"1"});
    // A date with totals but no ranked terms is not evidence of a ranking.
    // Keep the whole checked range because the divisor and even the source
    // (published cache vs. computed evidence) can change with the boundaries.
    const axis=found && dateAxis(found.data), row=found?.data.rows[0];
    const same=axis?.[0]?.date===from && axis.at(-1)?.date===to;
    if (found && same && found.data.total>0 && row && day(row.date) && row.date>=from && row.date<=to
        && Number.isFinite(row.dailyValue) && typeof row.term==="string" && row.term.trim()
        && axis.some(d=>d.date===row.date && d.status==="available") && matrix(found.data)?.length
        && field(found.data,"type")===field(data,"type")) {
        return {href:path+queryString(query),range:period(from,to),evidence:row.date+" 有詞彙排名"};
    }
    // Do not send the reader back to a range we just verified was empty.
    const start=shift(first,-30);
    const alternative=same && found?.data.total===0 && start ? rangeQuery(search,start,shift(from,-1)!) : query;
    return {href:path+queryString(alternative),range:period(alternative.from,alternative.to)};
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
    const videoQuery=rangeQuery(search,sampleStart>from?sampleStart:from,to);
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
    const row=same?.data.rows[0], date=channels?row?.peakDate:row?.date;
    const checked=same && matches(same.meta.coverage,start,end);
    const valid=checked && same.data.total>0 && day(date) && date>=start && date<=end &&
        typeof row?.peak==="number" && row.peak>0 && (!channels || same.meta.coverage.source==="stored-log-row-peaks");
    const fallback=checked && same.data.total===0 && start>liveStart;
    const a=fallback?earlier(30):start, b=fallback?shift(start,-1)!:end;
    const primary:Alternative|undefined=a<=b ? {
        href:target+queryString(rangeQuery(search,a,b)),range:period(a,b),
        evidence:valid?date+(channels?" 有頻道峰值":" 有影片峰值"):undefined,
    } : undefined;
    const sample=video?.data.rows[0];
    const confirmed=video && matches(video.meta.coverage,videoQuery.from,to) && video.data.total>0 &&
        day(sample?.date) && sample.date>=videoQuery.from && sample.date<=to &&
        typeof sample.peak==="number" && sample.peak>0;
    const alternative=video?.data.total===0 && start<=end ? query : videoQuery;
    return {primary,video:channels ? {
        href:"/live/days"+queryString(alternative),range:period(alternative.from,alternative.to),
        evidence:confirmed?sample.date+" 有影片峰值":undefined,
    }:undefined};
}

export async function otherGroup(read:ReadApi,path:string,search:Search,coverage:Coverage) {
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
    const checked=found && matches(found.meta.coverage,from,end) && found.meta.coverage.startBoundary==="exclusive";
    const valid=checked && (trend
        ? found.meta.coverage.metric===coverage.metric && found.data.series?.some(s=>s.points.some(p=>
            day(p.time) && p.time>from && p.time<=end && Number.isFinite(p.value)))
        : found.data.rows.some(r=>Number.isFinite(r.views) || Number.isFinite(r.videos)));
    const earlier=shift(from,-30);
    if (checked && !valid && earlier)
        return {range:period(shift(earlier,1)!,from),href:path+queryString({...query,days:"30",from:earlier,to:from})};
    return {range:period(shift(from,1)!,end),href:path+queryString(query),
        evidence:valid?(trend?"有七日趨勢值":"有排行數值"):undefined};
}

export async function otherCity(read:ReadApi,city:string,search:Search,data:ReportData) {
    const first=data.series?.[0]?.points[0]?.time, type=field(data,"type");
    if (!day(first) || !type) return;
    const from=shift(first,-30),to=shift(first,-1);
    if (!from || !to) return;
    const found=await probe(read,"mayor/cities/"+encodeURIComponent(city),
        {...rangeQuery(search,from,to),city:undefined,type,limit:"1"});
    if (!found || !matches(found.meta.coverage,from,to) || found.meta.coverage.metric!==type) return;
    // A rolling point is not proof of a same-day observation for a person.
    const latest=found.data.series?.flatMap(s=>s.points).filter(p=>day(p.time) && p.time>=from && p.time<=to
        && Number.isFinite(p.value)).map(p=>p.time).sort().at(-1);
    if (latest) return {from,to,latest};
    // An incomplete axis cannot establish that the entire interval was empty.
    if (found.data.series?.length && found.data.series.every(s=>s.points.length===30 &&
        s.points.every((p,i)=>p.time===shift(from,i) && p.value===null))) return {from,to,latest};
}

export async function otherCandidate(read:ReadApi,path:string,search:Search,data:ReportData) {
    const person=path.replace(/\/days\/\d{4}-\d{2}-\d{2}$/,"");
    const date=field(data,"date"),type=field(data,"type");
    if (!day(date) || !type) return;
    const query={...search,type,date:undefined,today:undefined,offset:undefined};
    // For a pinned day ask the person's own report for its default anchor.
    // On the default page check last week instead of repeating the first read.
    const week=shift(date,-7);
    if (!week) return;
    const target=person!==path || search.date || search.today ? person : person+"/days/"+week;
    const found=await probe(read,target.slice(1),{...query,limit:"1"});
    if (!found || field(found.data,"type")!==type) return;
    const actual=field(found.data,"date");
    if (!day(actual) || actual===date || found.meta.coverage.date!==actual ||
        (target!==person && actual!==week)) return;
    const metric=(label:string)=>found.data.metrics?.find(m=>m.label===label)?.value;
    const evidence=Number.isFinite(metric("已觀測單日量"))?"有單日觀測":
        Number.isFinite(metric("七日已觀測原始量"))?"有七日觀測":
        (metric("本頁來源影片")??0)>0?"有來源影片":undefined;
    if (evidence) return {range:actual,href:person+"/days/"+actual+queryString(query),evidence};
}
