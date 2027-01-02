import {test,type TestContext} from "node:test";
import assert from "node:assert/strict";
import {createRequire,registerHooks} from "node:module";
import type {ReactNode} from "react";
import {renderToReadableStream} from "react-dom/server";
import type {ReportData} from "./report-contract";
import type {ReadApi} from "../components/people/observation-recovery";
import {checkedSiblings,otherComparison,otherLiveTrend,relaxedCounts} from "./report-recovery";
import {mayorDay} from "../components/mayor-dates";
/** Reads for the page's own periods, apart from the two one-row checks of other reports below each empty one. */
const elsewhere=(url:string|URL)=>/\/api\/v1\/(?:ai\/days|live\/days|videos|tags\/videos)(?:\?|$)/.test(String(url));
function ownReads(calls:(string|URL)[],pages=1){
    const others=calls.filter(elsewhere).map(String);
    assert.equal(others.length,2*pages);
    assert.ok(others.every(url=>new URL(url,"https://example.com").searchParams.get("limit")==="1"),others.join());
    return calls.filter(url=>!elsewhere(url)).length;
}

const load=createRequire(import.meta.url);
const hook=registerHooks({
    resolve(specifier,context,next) {
        return next(specifier,specifier==="server-only"?{...context,conditions:[...context.conditions,"react-server"]}:context);
    },
});
const {ExpandedReport}:typeof import("../components/ExpandedReport")=load("../components/ExpandedReport");
const {LiveEmpty}:typeof import("../components/EmptyRecovery")=load("../components/EmptyRecovery");
const {UpcomingLive}:typeof import("../components/UpcomingLive")=load("../components/UpcomingLive");
load("./api");
hook.deregister();

const base:ReportData={title:"測試報表",columns:[],rows:[],limit:50,offset:0,total:0};
type Reply={data:unknown;coverage?:Record<string,unknown>}|number;
function serve(t:TestContext,respond:(path:string,query:URLSearchParams)=>Reply) {
    const calls:URL[]=[];
    t.mock.method(globalThis,"fetch",async(url:string)=>{
        const u=new URL(url),reply=respond(u.pathname.split("/api/v1/")[1],u.searchParams);
        calls.push(u);
        return typeof reply==="number" ? new Response(null,{status:reply}) : Response.json({data:reply.data,
            meta:{schemaVersion:1,timezone:"Asia/Taipei",requestedAt:"2026-10-11T05:00:00Z",warnings:[],coverage:reply.coverage??{}}});
    });
    return calls;
}
/** Waits for the checked counts; the static renderer would keep the pending links. */
async function settled(node:ReactNode) {
    const stream=await renderToReadableStream(node);
    await stream.allReady;
    return (await new Response(stream).text()).replaceAll("<!-- -->","");
}
const page=async(path:string,search={})=>settled(await ExpandedReport({path,apiPath:path.slice(1),family:path.split("/")[1],title:"報表",search}));
const links=(html:string)=>[...html.matchAll(/<a [^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/gs)].map(m=>({
    href:decodeURIComponent(m[1].replaceAll("&amp;","&")),text:m[2].replace(/<[^>]+>/g," ").replace(/\s+/g," ").trim(),primary:m[0].includes("bg-brand-700")}));
const list=(total:number)=>({data:{...base,total,rows:total?[{id:"x"}]:[]}});

test("an empty channel scope offers one checked change at a time and keeps the other conditions",async t=>{
    const calls=serve(t,(_,q)=>list(q.has("or")?0:23));
    const search={or:"1,2,12,13,14,81",q:"交通",hours:"24",limit:"50",offset:"0"};
    const html=await settled(LiveEmpty({path:"/live/current",apiPath:"live/current",search}));
    assert.equal(calls.length,3);
    assert.ok(calls.every(call=>call.searchParams.get("limit")==="1" && !call.searchParams.has("offset")));
    assert.match(html,/「新聞政治頻道」範圍目前有 0 場直播觀測/);
    const settledHtml=html.slice(html.lastIndexOf("已核對："));
    assert.match(settledHtml,/已核對：不限開播時間、移除搜尋「交通」，各自仍是 0 場/);
    assert.deepEqual(links(settledHtml).filter(link=>link.primary),[
        {href:"/live/current?q=交通&hours=24&limit=50",text:"改看全部頻道 已核對 23 場",primary:true}]);
});

test("counts that cannot be read are labelled unchecked, never as zero or available",async t=>{
    serve(t,()=>503);
    const html=await settled(LiveEmpty({path:"/live/current",apiPath:"live/current",search:{or:"1,2,12,13,14,81"}}));
    assert.match(html,/改看全部頻道<\/span><span[^>]*>場數尚未核對/);
    assert.doesNotMatch(html,/已核對/);
    assert.ok(links(html).every(link=>!link.primary));
    const never:ReadApi=()=>new Promise(()=>{});
    assert.deepEqual((await relaxedCounts(never,"live/current",{},[{label:"甲",drop:{}}],1)).map(item=>item.count),[undefined]);
    const odd:ReadApi=async()=>({ok:true,response:{data:{rows:[],total:4}}}) as never;
    assert.equal((await relaxedCounts(odd,"live/current",{},[{label:"甲",drop:{}}]))[0].count,undefined);
});

test("an unfiltered live list adds no request and links to other live reports",async t=>{
    const calls=serve(t,()=>503);
    const html=await settled(LiveEmpty({path:"/live/current",apiPath:"live/current",search:{}}));
    assert.equal(calls.length,0);
    assert.deepEqual(links(html).map(link=>link.href),["/live/days","/live/upcoming"]);
});

test("a long-running list names its duration as the cause, not the comparison dates",async t=>{
    const filters=[{key:"hours",label:"持續超過幾小時（1–168）",type:"number" as const,value:"8"}];
    const calls=serve(t,(_,q)=>q.get("hours")==="1"?list(4):{data:{...base,filters}});
    const html=await page("/live/continuous",{date:"2026-10-11",days:"5",hours:"8"});
    assert.equal(calls.length,2);
    assert.match(html,/目前沒有持續超過 8 小時的直播符合條件.*歷史比較日期只影響峰值欄位，改日期不會增加場數/s);
    assert.ok(links(html).some(link=>link.primary && link.href==="/live/continuous?date=2026-10-11&days=5&hours=1" && link.text==="改為超過 1 小時 已核對 4 場"));
    assert.doesNotMatch(html,/請調整日期或篩選條件/);
});

test("an empty category cloud names both fixed windows and leads to checked videos",async t=>{
    const sections=["short","long"].map(key=>({key,title:key,columns:[],rows:[]}));
    let videos=1;
    const calls=serve(t,path=>path.endsWith("/cloud")?{data:{...base,sections},coverage:{days:3,longDays:7}}
        :path.endsWith("/videos")?{data:{rows:videos?[{id:"x"}]:[],total:null}}:404);
    const html=await page("/tags/990001/cloud",{not:"6"});
    assert.match(html,/尚無可顯示的短期（3 天）與長期（7 天）詞彙權重.*這頁沒有日期選項/s);
    const check=calls.find(call=>call.pathname.endsWith("/tags/990001/videos"))!;
    assert.deepEqual(Object.fromEntries(check.searchParams),{not:"6",limit:"1"});
    assert.ok(links(html).some(link=>link.primary && link.href==="/tags/990001/videos?not=6" && /同分類的影片 已核對有影片/.test(link.text)));
    assert.ok(links(html).some(link=>link.href==="/tags/990001/days?not=6" && link.text==="改看逐日排行"));
    assert.doesNotMatch(html,/請調整日期|這個項目尚無觀測資料/);
    videos=0;
    const none=await page("/tags/990001/cloud");
    assert.match(none,/同分類的影片已核對為 0 支/);
    assert.ok(links(none).every(link=>!link.primary));
});

test("a report without controls says its scope is fixed, and one with filters points to them",async t=>{
    serve(t,path=>({data:path.startsWith("groups")?base:{...base,filters:[{key:"from",label:"開始",type:"date",value:""}]}}));
    assert.match(await page("/groups/media"),/這頁的範圍固定，沒有日期或篩選選項。/);
    const filtered=await page("/ai/events/8/people");
    assert.match(filtered,/可在上方調整日期或篩選條件。/);
    assert.doesNotMatch(filtered,/範圍固定/);
});

const terms=["甲","乙"];
function comparison(from:string,to:string,known:Record<string,number>={}):ReportData {
    const days=(Date.parse(to)-Date.parse(from))/86400000+1;
    const axis=Array.from({length:days},(_,i)=>mayorDay(from,i)!);
    return {...base,series:terms.map(name=>({name,unit:"觀看引用",points:axis.map(time=>({time,value:name==="甲"?known[time]??null:null}))}))};
}
const period={from:"2026-10-05",to:"2026-10-11"};

test("an empty comparison switches to the verified date nearest the query and separates the category scope",async t=>{
    const calls=serve(t,(_,q)=>({data:comparison(q.get("from")!,q.get("to")!,q.has("tagid")?{"2026-09-10":9,"2026-09-20":0}:{"2026-10-07":5})}));
    const html=await page("/tags/compare",{...period,tags:"甲,乙",tagid:"3,4",type:"tags_views"});
    assert.equal(calls.length,3);
    assert.deepEqual(calls.slice(1).map(call=>[call.searchParams.get("from"),call.searchParams.get("to"),call.searchParams.get("tagid")]),
        [["2026-09-05","2026-10-11","3,4"],["2026-10-05","2026-10-11",null]]);
    assert.match(html,/2026-10-05 至 2026-10-11 沒有可比較的七日數值.*所選分類在這段日期沒有「觀看引用」的每日快取，與選了哪些詞彙無關/s);
    const found=links(html);
    assert.deepEqual(found.filter(link=>link.text.includes("有七日趨勢值")),[
        {href:"/tags/compare?from=2026-09-14&to=2026-09-20&tags=甲,乙&tagid=3,4&type=tags_views",text:"詞彙比較 · 2026-09-20 有七日趨勢值 · 甲 0 觀看引用 2026-09-14 至 2026-09-20",primary:true},
        {href:"/tags/compare?from=2026-10-05&to=2026-10-11&tags=甲,乙&type=tags_views",text:"不限分類的比較 · 2026-10-07 有七日趨勢值 · 甲 5 觀看引用 2026-10-05 至 2026-10-11",primary:false}]);
});

test("a fully checked comparison miss states the span once and offers no guess",async t=>{
    const calls=serve(t,(_,q)=>({data:comparison(q.get("from")??period.from,q.get("to")??period.to)}));
    const html=await page("/tags/compare");
    assert.equal(ownReads(calls),2);
    assert.match(html,/已核對 2026-09-05 至 2026-10-11，2 組 × 37 天，七日趨勢有值 0 筆。.*可在上方改查其他日期/s);
    assert.doesNotMatch(html,/試查|重新查詢/);
});

test("a comparison check stays within 90 days, never passes today and proves nothing on failure",async()=>{
    const asked:string[]=[];
    const read:ReadApi=async(_,search)=>{asked.push(search!.from+"/"+search!.to);return {ok:false,status:504,code:"X"};};
    const run=(from:string,to:string,today:string)=>otherComparison(read,"/tags/compare",{},comparison(from,to),today);
    const failed=await run("2026-08-01","2026-08-07","2026-08-10");
    await run("2026-06-01","2026-07-30","2026-10-11");
    await run("2026-05-01","2026-07-29","2026-10-11");
    assert.deepEqual(asked,["2026-07-02/2026-08-10","2026-05-02/2026-07-30","2026-04-01/2026-04-30"]);
    assert.match(failed!.dates.note,/查詢逾時，無法確認/);
    assert.equal(failed!.dates.evidence,undefined);
});

const keywordLive="/keywords/"+encodeURIComponent("交通")+"/live/trends";
/** A live trend as the API returns it; the daily chart leaves out the end date. */
function live(from:string,to:string,known:Record<string,number>={},names=["泛藍／交通","泛綠／交通"]):ReportData {
    const axis=Array.from({length:(Date.parse(to)-Date.parse(from))/86400000+1},(_,i)=>mayorDay(from,i)!);
    const series=names.map((name,i)=>({name,unit:"人次",points:axis.map(time=>({time,value:i===0?known[time]??null:null}))}));
    return {...base,series,columns:[{key:"date",label:"日期",kind:"date"},{key:"value",label:"值",kind:"number"}],rows:[{date:to,value:null}],total:1};
}
const trendCalls=(calls:URL[],path:string)=>calls.filter(call=>call.pathname.endsWith(path));

test("an empty keyword live trend leads with its nearest verified period and separately checked reports",async t=>{
    const calls=serve(t,(path,q)=>path.endsWith("/live/trends")?{data:live(q.get("from")??"2026-10-01",q.get("to")??"2026-10-11",{"2026-09-20":0})}
        :path.endsWith("/videos")?{data:{rows:[{id:"x"}],total:null}}:{data:live("2026-10-01","2026-10-11")});
    const html=await page(keywordLive,{group:"position",type:"tags_views"});
    assert.equal(calls.length,4);
    assert.deepEqual(Object.fromEntries(trendCalls(calls,"/live/trends")[1].searchParams),
        {group:"position",type:"tags_views",from:"2026-09-01",to:"2026-10-11",limit:"1"});
    assert.match(html,/2026-10-01 至 2026-10-11 沒有直播趨勢值.*2 組 × 11 天，有值 0 筆.*已核對 2026-09-01 至 2026-10-11，1 天有值/s);
    assert.deepEqual(links(html).filter(link=>link.primary && link.href.startsWith("/")),[
        {href:"/keywords/交通/live/trends?group=position&type=tags_views&from=2026-09-10&to=2026-09-20",
            text:"直播趨勢 · 2026-09-20 有七日趨勢值 · 泛藍／交通 0 人次 2026-09-10 至 2026-09-20",primary:true}]);
    assert.ok(links(html).some(link=>link.href==="/keywords/交通/videos" && link.text==="這個關鍵字的影片 已核對有資料"));
    assert.match(html,/已核對沒有資料：群組趨勢/);
    assert.ok(html.indexOf("沒有直播趨勢值")<html.indexOf("所列 2 組"));
});

test("an empty daily live trend keeps its end-date rule, group names and an unchecked earlier period apart",async t=>{
    let known:Record<string,number>={};
    const day=(from:string,to:string)=>({...live(from,mayorDay(to,-1)!,known,["3","5"]),columns:[{key:"tag",label:"分類"},{key:"total",label:"總合",kind:"number" as const}],
        rows:[{tag:"3",total:null}],filters:[]});
    const calls=serve(t,(path,q)=>path==="live/trends/daily"?{data:day(q.get("from")??"2026-10-04",q.get("to")??"2026-10-11"),
        coverage:{from:q.get("from")??"2026-10-04",to:q.get("to")??"2026-10-11"}}:503);
    const empty=await page("/live/trends/daily",{group:"party"});
    assert.deepEqual(Object.fromEntries(trendCalls(calls,"/daily")[1].searchParams),{group:"party",from:"2026-09-04",to:"2026-10-11",limit:"1"});
    assert.match(empty,/2026-10-04 至 2026-10-10 沒有直播趨勢值.*已核對 2026-09-04 至 2026-10-10，2 組 × 37 天，七日趨勢有值 0 筆.*試查其他期間（未確認有資料）.*2026-08-05 至 2026-09-03/s);
    assert.ok(links(empty).some(link=>link.href==="/live/days" && link.text==="每日直播排行 尚未核對"));
    assert.ok(links(empty).every(link=>!link.primary));
    known={"2026-09-12":8};
    const found=links(await page("/live/trends/daily",{group:"party"})).filter(link=>link.primary);
    assert.deepEqual(found.map(link=>link.href),["/live/trends/daily?group=party&from=2026-09-06&to=2026-09-13"]);
    assert.match(found[0].text,/2026-09-12 有七日趨勢值 · 泛藍 8 人次/);
});

test("a daily summary value on the excluded end date, or any zero, is not an empty trend",async t=>{
    const calls=serve(t,()=>({data:{...live("2026-10-04","2026-10-10"),columns:[{key:"tag",label:"分類"},{key:"total",label:"總合",kind:"number"}],rows:[{tag:"甲",total:5}]}}));
    assert.doesNotMatch(await page("/live/trends/daily"),/沒有直播趨勢值/);
    assert.equal(calls.length,1);
    const zero=serve(t,()=>({data:live("2026-10-04","2026-10-10",{"2026-10-05":0})}));
    assert.doesNotMatch(await page(keywordLive),/沒有直播趨勢值/);
    assert.equal(zero.length,1);
});

test("live trend checks stay in range and prove nothing on failure or timeout",async()=>{
    const asked:string[]=[];
    const read:ReadApi=async(_,search)=>{asked.push(search!.from+"/"+search!.to+"/"+search!.today);return {ok:false,status:503,code:"X"};};
    const run=(from:string,to:string,search={},path="/live/trends/daily")=>otherLiveTrend(read,path,search,live(from,to),"2026-10-11");
    const failed=await run("2026-10-04","2026-10-09");
    await run("2026-10-04","2026-10-09",{today:"1"});
    await run("2022-11-25","2022-11-30");
    await run("2026-07-01","2026-09-29",{},keywordLive);
    assert.deepEqual(asked,["2026-09-04/2026-10-11/undefined","2026-09-04/2026-10-11/1","2022-11-19/2022-12-31/undefined","2026-06-01/2026-06-30/undefined"]);
    assert.match(failed!.note,/無法確認/);assert.equal(failed!.evidence,undefined);
    const never:ReadApi=()=>new Promise(()=>{});
    assert.match((await otherLiveTrend(never,keywordLive,{},live("2026-10-01","2026-10-11"),"2026-10-11",undefined,1))!.note,/查詢逾時/);
    assert.deepEqual((await checkedSiblings(never,[{label:"甲",href:"/live/days"},{label:"乙",href:"/live/current",trend:true}],1)).map(item=>item.known),[undefined,undefined]);
});

test("an empty upcoming list links to checked live lists and labels the time as a query time",async t=>{
    const meta={schemaVersion:1,requestedAt:"2026-10-11T05:00:00Z",updatedAt:null,timezone:"Asia/Taipei",source:"mariadb",dataset:"live",coverage:{},warnings:[]} as const;
    const show=(updatedAt:string|null=null)=>settled(UpcomingLive({data:{rows:[],through:"2026-10-18T05:00:00Z",hasMore:false},meta:{...meta,updatedAt,coverage:{},warnings:[]}}));
    let total=3;
    const calls=serve(t,path=>path==="live/current"?list(total):list(12));
    const html=await show();
    assert.deepEqual(calls.map(call=>call.pathname.split("/api/v1/")[1]+call.search).sort(),["live/current?limit=1","live/days?limit=1"]);
    assert.match(html,/<header.*查詢時間 2026-10-11 13:00（台北時間）.*<\/header>/s);
    assert.doesNotMatch(html,/更新於/);
    const found=(text:string)=>links(text.slice(text.lastIndexOf("看即時直播")-600)).filter(link=>/^看/.test(link.text) && /核對/.test(link.text));
    assert.deepEqual(found(html),[{href:"/live/current",text:"看即時直播 已核對 3 場",primary:true},{href:"/live/days",text:"看每日直播排行 已核對 12 部影片",primary:false}]);
    total=0;
    const none=await show();
    assert.match(none,/已核對：即時直播 0 場。/);
    assert.ok(links(none).some(link=>link.primary && link.href==="/live/days"));
    serve(t,()=>503);
    const failed=await show("2026-10-11T04:00:00Z");
    assert.match(failed,/更新於 2026-10-11 12:00/);
    assert.doesNotMatch(failed,/查詢時間|已核對/);
    assert.match(failed,/看即時直播<\/span><span[^>]*>數量尚未核對/);
});

test("a category live list without recorded peaks leads to the daily ranking checked for the same day",async t=>{
    const calls=serve(t,path=>path.startsWith("tags/")?{data:base,coverage:{from:"2026-10-11",to:"2026-10-11"}}:{data:{rows:[{}],total:1}});
    const html=await page("/tags/7/live/videos");
    assert.match(html,/這個範圍沒有記錄來源峰值的直播.*也計入有效取樣.*可帶入日期的沿用本頁日期.*2026-10-11 這個分類的每日直播排行.*已核對有資料/s);
    assert.ok(html.replaceAll("&amp;","&").includes('href="/live/days?tagid=7&date=2026-10-11"'));
    // Exactly the two reports it links to, one row each, after the page's own read.
    assert.deepEqual(calls.filter(url=>url.searchParams.get("limit")==="1").map(url=>url.pathname),["/api/v1/live/days","/api/v1/tags/7/videos"]);
});

test("a page past the last one never claims the category has no recorded peaks",async t=>{
    serve(t,path=>path.startsWith("tags/")?{data:{...base,total:3,offset:50},coverage:{to:"2026-10-11"}}:503);
    assert.doesNotMatch(await page("/tags/7/live/videos",{offset:"50"}),/沒有記錄來源峰值|<nav aria-label="改看其他報表"/);
});

test("a category trend tells missing days apart from a metric without usable values",async t=>{
    const trend=(observedDays:number,views:number|null)=>({data:{...base,total:2,series:[{name:"甲",unit:"平均觀看",points:["2026-10-10","2026-10-11"].map(time=>({time,value:null}))}],
        columns:[{key:"date",label:"日期"},{key:"views",label:"觀看",kind:"number"},{key:"observedDays",label:"有資料天數",kind:"number"}],
        rows:["2026-10-10","2026-10-11"].map(date=>({date,views,observedDays,value:null}))}});
    let reply=trend(0,null);
    serve(t,path=>path==="tags/7/trends"?reply:503);
    assert.match(await page("/tags/7/trends"),/2 個時點都缺少每日紀錄/);
    reply=trend(7,900);
    const partial=await page("/tags/7/trends");
    assert.match(partial,/2 個時點的所選度量都沒有可用值，其他欄位見下方明細/);
    assert.doesNotMatch(partial,/缺少每日紀錄/);
    assert.match(partial,/<h2[^>]*>觀測資料<\/h2>.*?<table/s);
});

test("an empty trend is one card: its method and per-group zeros fold behind one line, measured ones stay open",async t=>{
    let known:Record<string,number>={};
    serve(t,(path,q)=>path.endsWith("/live/trends")?{data:live(q.get("from")??"2026-10-01",q.get("to")??"2026-10-11",known)}:503);
    const folded=await page(keywordLive);
    assert.match(folded,/沒有直播趨勢值.*<details[^>]*><summary[^>]*>各組逐日數值與計算說明<\/summary>.*所列 2 組/s);
    known={"2026-10-11":3};
    assert.doesNotMatch(await page(keywordLive),/各組逐日數值與計算說明/);
});

test("a missing trend keyword explains vocabulary coverage without treating unrelated reports as evidence",async t=>{
    const from="2026-10-01",to="2026-10-11";
    const calls=serve(t,()=>({data:{...live(from,to),analysis:{
        kind:"live",group:"position",from,to,revision:1,sources:[],unknownTerm:true,
    }}}));
    const html=await page(keywordLive,{group:"position",type:"tags_views"});
    assert.match(html,/詞彙表未完整收錄這個關鍵字/);
    assert.match(html,/空白不代表數值為零/);
    assert.doesNotMatch(html,/已核對有資料/);
    assert.equal(calls.length,1);
});
