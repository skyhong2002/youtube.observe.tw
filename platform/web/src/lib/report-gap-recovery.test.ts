import {test,type TestContext} from "node:test";
import assert from "node:assert/strict";
import {createRequire,registerHooks} from "node:module";
import {renderToStaticMarkup} from "react-dom/server";
import type {ReportData} from "./report-contract";
import {otherCandidate,otherRanking} from "./report-recovery";
import {mayorDay} from "../components/mayor-dates";
import {renderSettled} from './render-settled';
/** Reads for the page's own periods, apart from the two one-row checks of other reports below each empty one. */
const elsewhere=(url:string|URL)=>/\/api\/v1\/(?:ai\/days|live\/days|videos|tags\/videos)(?:\?|$)/.test(String(url));
function ownReads(calls:(string|URL)[],pages=1){
    const others=calls.filter(elsewhere).map(String);
    assert.equal(others.length,2*pages);
    assert.ok(others.every(url=>new URL(url,"https://example.com").searchParams.get("limit")==="1"),others.join());
    return calls.filter(url=>!elsewhere(url)).length;
}

// Load only the server marker with the react-server condition, as in report-context.
const hook=registerHooks({
    resolve(specifier,context,next) {
        return next(specifier,specifier==="server-only"?{...context,conditions:[...context.conditions,"react-server"]}:context);
    },
});
const {ExpandedReport}:typeof import("../components/ExpandedReport")=createRequire(import.meta.url)("../components/ExpandedReport");
const {reportGap}:typeof import("../components/ReportGaps")=createRequire(import.meta.url)("../components/ReportGaps");
const {api}:typeof import("./api")=createRequire(import.meta.url)("./api");
hook.deregister();

const base:ReportData={title:"測試報表",columns:[],rows:[],limit:1,offset:0,total:0};
const type={key:"type",label:"觀測度量",type:"select" as const,value:"tags_video",options:[{label:"影片引用",value:"tags_video"}]};
const dates=(from:string,n:number)=>Array.from({length:n},(_,i)=>mayorDay(from,i)!);
const cityPath="/mayor/cities/taipei", personPath=cityPath+"/people/"+encodeURIComponent("甲");
const keywordPath="/keywords/test/days";
const search={type:type.value,offset:"0",limit:"20",today:"2"};
const primaryLinks=(html:string)=>html.match(/<a [^>]*bg-brand-700[^>]*>.*?<\/a>/gs)??[];
const render=async(path:string,extra={})=>renderToStaticMarkup(await ExpandedReport({
    path,apiPath:path.slice(1),family:path.split("/")[1],title:base.title,search:{...search,...extra},
}));
const settledRender=async(path:string,extra={})=>renderSettled(await ExpandedReport({
    path,apiPath:path.slice(1),family:path.split("/")[1],title:base.title,search:{...search,...extra},
}));
function reads(t:TestContext,respond:(url:URL,index:number)=>{data:ReportData;coverage:Record<string,unknown>}|number) {
    const calls:URL[]=[];
    t.mock.method(globalThis,"fetch",async(url:string)=>{
        const u=new URL(url);
        calls.push(u);
        const reply=respond(u,calls.length);
        if(typeof reply==="number") return new Response(null,{status:reply});
        return Response.json({data:reply.data,meta:{schemaVersion:1,timezone:"Asia/Taipei",requestedAt:"2026-10-11T05:00:00Z",
            warnings:[],coverage:reply.coverage}});
    });
    return calls;
}

function person(date:string,daily:number|null=null) {
    const rows=["一","二","三","四"].map(name=>({kind:"分類日觀測",name,views:null,videos:daily,importance:null,change:null}));
    const data:ReportData={...base,rows,total:4,filters:[type,{key:"date",type:"date",label:"日期",value:date}],
        metrics:[{label:"已觀測單日量",value:daily},{label:"七日已觀測原始量",value:daily},{label:"本頁來源影片",value:0}],
        navigation:[{label:"前一日",href:personPath+"/days/2026-10-09?type=tags_video"},
            {label:"後一日",href:personPath+"/days/2026-10-11?type=tags_video"}]};
    return {data,coverage:{date,metric:type.value,rollingObservedBuckets:daily===null?0:1,candidateInConfiguration:true}};
}
function city(from:string,n:number,known:Record<string,number>={},other:number|null=null) {
    const axis=dates(from,n);
    const series=["甲","乙"].map(name=>({name,unit:"影片引用",points:axis.map(time=>({time,value:name==="甲"?known[time]??null:other}))}));
    return {data:{...base,filters:[type],series},coverage:{from,to:axis.at(-1),metric:type.value}};
}
test("a checked empty weekday is not a shortcut, and a matching city zero is a rolling observation only",async t=>{
    const calls=reads(t,(_,i)=>i===1?person("2026-10-10"):i===2?person("2026-10-03"):city("2026-09-11",30,{"2026-09-17":4,"2026-09-19":0},30));
    const html=await render(personPath,{today:undefined,view:"share"});
    assert.equal(calls.length,3);
    assert.ok(calls[1].pathname.endsWith(personPath+"/days/2026-10-03"));
    assert.ok(calls[2].pathname.endsWith(cityPath));
    assert.deepEqual(Object.fromEntries(calls[2].searchParams),{type:type.value,view:"share",limit:"1",from:"2026-09-11",to:"2026-10-10"});
    assert.match(html,/name="date".*已核對上週同日 2026-10-03.*縣市趨勢 · 2026-09-19 有七日趨勢值 · 甲 0 影片引用.*切換人物觀測日期.*前一日.*後一日/s);
    assert.doesNotMatch(html,/href="[^"]*days\/2026-10-03|有單日觀測|試查 30 天縣市觀測/);
});

test("another candidate's values cannot confirm this person or repeat a checked empty range",async t=>{
    const calls=reads(t,(_,i)=>i===1?person("2026-10-10"):i===2?person("2026-10-03"):city("2026-09-11",30,{},99));
    const html=await render(personPath,{today:undefined});
    assert.equal(calls.length,3);
    assert.match(html,/已核對 2026-09-11 至 2026-10-10.*30 天都缺少七日觀測值.*試查縣市趨勢（尚未查詢）.*2026-08-12 至 2026-09-10/s);
    assert.match(html,/已核對 2026-09-11 至 2026-10-10，此人 30 天的七日觀測有值 0 筆。.*<summary[^>]*>查詢範圍與結果<\/summary>.*<li>已核對 2026-10-04 至 2026-10-10.*0 \/ 28 筆。<\/li><li>已核對上週同日.*<\/li><li>已核對 2026-09-11.*<\/details>.*<details[^>]*><summary[^>]*>其他日期與縣市（未確認有資料）.*試查縣市趨勢/s);
    assert.doesNotMatch(html,/尚未確認其他日期/);
    assert.equal(primaryLinks(html).length,0);
    assert.doesNotMatch(html,/有七日趨勢值|href="[^"]*days\/2026-10-03|試查 30 天縣市觀測/);
});

test("a confirmed weekday appears once before manual navigation and skips city lookup",async t=>{
    const calls=reads(t,(_,i)=>i===1?person("2026-10-10"):person("2026-10-03",0));
    const html=await render(personPath,{today:undefined});
    assert.equal(calls.length,2);
    assert.equal(html.match(/href="[^"]*days\/2026-10-03/g)?.length,1);
    assert.equal(primaryLinks(html).length,1);
    assert.match(primaryLinks(html)[0]!,/人物觀測 · 有單日觀測 0/);
    assert.doesNotMatch(html,/尚未確認其他日期/);
    assert.match(html,/人物觀測 · 有單日觀測 0.*切換人物觀測日期.*前一日/s);
});

test("a failed person check keeps the retry and city trial secondary and does not probe further",async t=>{
    const calls=reads(t,(_,i)=>i===1?person("2026-10-10"):504);
    const html=await render(personPath,{today:undefined});
    assert.equal(calls.length,2);
    assert.equal(primaryLinks(html).length,0);
    assert.match(html,/尚未確認其他日期.*2026-10-03 查詢逾時，無法確認。.*其他日期與縣市（未確認有資料）.*重新查詢上週同日 2026-10-03.*試查 30 天縣市觀測/s);
});

for (const [channel,video] of [[false,false],[false,true],[true,false],[true,true]]) {
    test(`live gap separates verified links from trials (channel=${channel}, video=${video})`,async t=>{
        const calls=reads(t,url=>{
            const isVideo=url.pathname.endsWith("/live/days");
            const from=url.searchParams.get("from")!,to=url.searchParams.get("to")!;
            const rows=isVideo ? (video?[{date:to,peak:400}]:[]) : (channel?[{peakDate:to,peak:150}]:[]);
            return {data:{...base,rows,total:rows.length},coverage:{from,to,source:isVideo?"log":"stored-log-row-peaks"}};
        });
        const html=renderToStaticMarkup(await reportGap("/live/channels",base,{tagid:"5",offset:"20"},{from:"2026-10-04",to:"2026-10-11"}));
        assert.equal(calls.length,2);
        assert.equal(primaryLinks(html).length,channel||video?1:0);
        assert.equal(html.includes("尚未確認其他期間或每日直播"),!channel&&!video);
        assert.match(html,/已核對 2026-09-20 至 2026-10-03/);
        assert.match(html,/僅查詢原期間最後 7 天。已核對 2026-10-05 至 2026-10-11/);
        if (channel) assert.match(primaryLinks(html)[0]!,/頻道排行 · 2026-10-03 有頻道峰值 150/);
        else assert.match(html,/<details.*試查其他期間（未確認有資料）.*試查頻道排行（尚未查詢）.*2026-09-04 至 2026-09-19/s);
        if (video) {
            assert.match(html,/有影片峰值 400 人.*改看 10\/11 每日直播.*查看已核對的區間/s);
            if (!channel) assert.match(primaryLinks(html)[0]!,/改看 10\/11 每日直播/);
        } else assert.match(html,/試查每日直播（尚未查詢）/);
        assert.doesNotMatch(html,/offset=|<nav .*bg-brand-700/s);
    });
}

test("month-long city gaps use one contiguous eight-week check and preserve view, metric and zero",async t=>{
    const calls=reads(t,(_,i)=>i===1?city("2026-09-11",30):city("2026-07-17",56,{"2026-07-20":5,"2026-07-24":0}));
    const html=await render(cityPath,{view:"share",days:"30"});
    assert.equal(calls.length,2);
    assert.deepEqual(Object.fromEntries(calls[1].searchParams),{type:type.value,limit:"1",view:"share",from:"2026-07-17",to:"2026-09-10"});
    assert.match(html,/已核對 2026-07-17 至 2026-09-10，2 天有值.*view=share.*2026-07-24 有七日趨勢值 · 甲 0 影片引用.*試查 90 天/s);
});

function ranking(from:string,n:number,hits:string[]=[]) {
    const axis=dates(from,n), term="測試詞";
    const rows=hits.length?[{date:hits[0],term,rank:1,dailyValue:0}]:[];
    const matrix=hits.length?[{rank:1,...Object.fromEntries(hits.map(date=>[date,{value:term}]))}]:[];
    const data:ReportData={...base,rows,total:hits.length,filters:[type,{key:"diff",label:"排名方式",type:"select",value:"1"}],
        sections:[{key:"rank-matrix",title:"逐日排名對照",columns:[],rows:matrix},
            {key:"daily-metrics",title:"每日總量與缺漏",columns:[],rows:axis.map(date=>({date,status:hits.includes(date)?"available":"unavailable"}))}]};
    return {data,coverage:{appliedDiff:true,requestedDiff:true,comparableLineage:true}};
}
const current=ranking("2026-10-04",8), nearby=ranking("2026-09-20",14);
test("a fully missing fortnight triggers one adjacent check, retaining the entire verified ranking window",async t=>{
    const calls=reads(t,(_,i)=>i===1?current:i===2?nearby:ranking("2026-09-04",16,["2026-09-07","2026-09-18"]));
    const html=await render(keywordPath,{days:"7",or:"3,4",not:"6"});
    assert.equal(calls.length,3);
    assert.deepEqual(Object.fromEntries(calls[2].searchParams),{type:type.value,limit:"1",or:"3,4",not:"6",from:"2026-09-04",to:"2026-09-19"});
    assert.match(html,/已核對 2026-09-04 至 2026-09-19.*已核對 2026-09-20 至 2026-10-03.*limit=20.*or=3%2C4.*not=6.*from=2026-09-04.*to=2026-09-19.*diff=1.*期間最後排名日 2026-09-18/s);
    assert.doesNotMatch(html,/原值 0|尚未查詢/);
});

test("a second timeout keeps the first result and only retries the failed interval",async t=>{
    const calls=reads(t,(_,i)=>i===1?current:i===2?nearby:504);
    const html=await render(keywordPath);
    assert.equal(calls.length,3);
    assert.match(html,/已核對 2026-09-20 至 2026-10-03.*2026-09-04 至 2026-09-19 查詢逾時.*重新查詢逐日排行/s);
    assert.doesNotMatch(html,/尚未查詢|有詞彙排名|前 30 天/);
});

test("a verified zero in the nearest range stops the search and preserves explicit ranking mode",async t=>{
    const calls=reads(t,(_,i)=>i===1?current:ranking("2026-09-20",14,["2026-09-27"]));
    const html=await render(keywordPath,{diff:"1"});
    assert.equal(calls.length,2);
    assert.match(html,/diff=1.*from=2026-09-20.*to=2026-10-03.*2026-09-27 有詞彙排名 · 測試詞 原值 0/s);
    assert.doesNotMatch(html,/試查逐日排行|2026-09-04/);
});

test("a misaligned city response cannot establish the absence of observations",async t=>{
    const calls=reads(t,(_,i)=>i===1?city("2026-09-11",30):city("2026-07-18",56,{"2026-07-20":7}));
    const html=await settledRender(cityPath);
    assert.equal(ownReads(calls),2);
    assert.match(html,/2026-07-17 至 2026-09-10 未取得完整且相符的結果，無法確認。.*重新查詢/s);
    assert.doesNotMatch(html,/有七日趨勢值|七日趨勢有值 0 筆/);
});

test("two complete misses report exactly thirty checked days and mark the next interval as unchecked",async t=>{
    const calls=reads(t,(_,i)=>i===1?current:i===2?nearby:ranking("2026-09-04",16));
    const html=await render(keywordPath);
    assert.equal(calls.length,3);
    assert.match(html,/已核對 2026-09-04 至 2026-10-03.*前 30 天.*「修改條件」.*試查逐日排行（尚未查詢）.*2026-08-05 至 2026-09-03/s);
});

test("a deadline ends both recovery paths without launching more requests",async()=>{
    let calls=0;
    const slow=async()=>{calls++;return new Promise<never>(()=>{});};
    const term=await otherRanking(slow,keywordPath,{},current.data,5);
    const candidate=await otherCandidate(slow,personPath,{},person("2026-10-10").data,5);
    assert.equal(calls,2);
    assert.match(term!.note,/逾時/);
    assert.match(candidate!.note,/逾時/);
    assert.equal(candidate!.checkedDate,undefined);
});

test("a verified miss with too little time left does not start a second query",async t=>{
    const calls=reads(t,(_,i)=>i===1?nearby:person("2026-10-03"));
    const term=await otherRanking(api,keywordPath,{},current.data,450);
    const candidate=await otherCandidate(api,personPath,{},person("2026-10-10").data,450);
    assert.equal(calls.length,2);
    assert.equal(term?.unchecked,true);
    assert.equal(candidate?.checkedDate,"2026-10-03");
    assert.equal(candidate?.city,undefined);
});
