import {test,type TestContext} from "node:test";
import assert from "node:assert/strict";
import {createRequire,registerHooks} from "node:module";
import type {ReactNode} from "react";
import {renderToReadableStream} from "react-dom/server";
import type {ReportData} from "./report-contract";
import type {ReadApi} from "../components/people/observation-recovery";
import {otherComparison,relaxedCounts} from "./report-recovery";
import {mayorDay} from "../components/mayor-dates";

const load=createRequire(import.meta.url);
const hook=registerHooks({
    resolve(specifier,context,next) {
        return next(specifier,specifier==="server-only"?{...context,conditions:[...context.conditions,"react-server"]}:context);
    },
});
const {ExpandedReport}:typeof import("../components/ExpandedReport")=load("../components/ExpandedReport");
const {LiveEmpty}:typeof import("../components/EmptyRecovery")=load("../components/EmptyRecovery");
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
    assert.equal(calls.length,2);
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
