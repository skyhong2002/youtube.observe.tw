import {test,type TestContext} from "node:test";
import assert from "node:assert/strict";
import {createRequire,registerHooks} from "node:module";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import type {ReportData} from "./report-contract";
import {renderSettled} from './render-settled';
/** Reads for the page's own periods, apart from the two one-row checks of other reports below each empty one. */
const elsewhere=(url:string|URL)=>/\/api\/v1\/(?:ai\/days|live\/days|videos|tags\/videos)(?:\?|$)/.test(String(url));
function ownReads(calls:(string|URL)[],pages=1){
    const others=calls.filter(elsewhere).map(String);
    assert.equal(others.length,2*pages);
    assert.ok(others.every(url=>new URL(url,"https://example.com").searchParams.get("limit")==="1"),others.join());
    return calls.filter(url=>!elsewhere(url)).length;
}

// Select the server entry of the Next marker for these server components only.
// Keep React's ordinary entry so the test can render the returned JSX to HTML.
const load = createRequire(import.meta.url);
const hook = registerHooks({
    resolve(specifier, context, next) {
        return next(specifier, specifier==="server-only" ? {...context,conditions:[...context.conditions,"react-server"]} : context);
    },
});
const {ExpandedReport}:typeof import("../components/ExpandedReport") = load("../components/ExpandedReport");
const {PromptPreview}:typeof import("../components/PromptPreview") = load("../components/PromptPreview");
const {AiDayPromptBoard}:typeof import("../components/ai/AiDayPromptBoard") = load("../components/ai/AiDayPromptBoard");
const {ReportFilters}:typeof import("../components/Filters") = load("../components/Filters");
hook.deregister();

const props=(path:string)=>({path,apiPath:path.slice(1),search:{},title:"報表",family:path.split("/")[1]});
function responses(t:TestContext, data:Record<string,unknown>, coverage:Record<string,unknown>={}) {
    t.mock.method(globalThis,"fetch",async(url:string)=>{
        const key=new URL(url).pathname.split("/api/v1/")[1];
        if(!Object.hasOwn(data,key))return new Response(null,{status:404});
        return Response.json({data:data[key],meta:{schemaVersion:1,timezone:"Asia/Taipei",coverage,warnings:[],requestedAt:"2026-10-11T05:00:00Z"}});
    });
}
const report:ReportData={title:"測試報表",columns:[],rows:[],limit:50,total:0,offset:0};
const render=async(path:string)=>renderToStaticMarkup(await ExpandedReport(props(path)));

const settledRender=async(path:string)=>renderSettled(await ExpandedReport(props(path)));

test("tag headings resolve the path ID and retain the full date axis when observations are missing",async t=>{
    responses(t,{
        "filter-options/tags":{kind:"tags",rows:[{id:"3",label:"測試分類"}],missingIds:[],hasMore:false},
        "tags/3/days":{...report,sections:[{key:"daily-metrics",title:"每日總量",columns:[{key:"date",label:"日期"}],rows:[{date:"2026-10-09"},{date:"2026-10-10"}]}]},
        "tags/3/trends":report,
        "tags/4/trends":report,
    },{from:"2026-10-02",to:"2026-10-11"});
    const days=await render("/tags/3/days");
    assert.match(days,/測試分類（#3） · 測試報表/);
    assert.match(days,/2026-10-09 至 2026-10-10 · 共 2 天/);
    assert.match(await render("/tags/3/trends"),/測試分類（#3）.*2026-10-02 至 2026-10-11/);
    assert.match(await render("/tags/4/trends"),/分類 #4（名稱無法取得）/);
});

test("daily rank matrix explains the selected-day divisor even with missing and withheld dates",async t=>{
    const days = Array.from({length:8}, (_, i) => ({
        date:"2026-10-"+String(i+4).padStart(2,"0"),
        status:i < 5 ? "unavailable" : i === 5 ? "withheld" : "available",
    }));
    const data = {...report,sections:[
        {key:"rank-matrix",title:"逐日排名對照",columns:[{key:"rank",label:"名次"}],rows:[{rank:1}]},
        {key:"daily-metrics",title:"每日總量與缺漏",columns:[{key:"date",label:"日期"}],rows:days},
    ]};
    responses(t,{"tags/3/days":data},{appliedDiff:true,requestedDiff:true});
    const html=await render("/tags/3/days");
    assert.match(html,/逐日排名對照.*有效資料 2 \/ 8 天，缺少的 6 天仍計入分母，不代表零。.*差值 = 當日原值 −（該詞期間合計 ÷ 8 天）.*<table.*每日總量與缺漏/s);
});

test("daily ranks exclude malformed dates and explain when requested differences were disabled",async t=>{
    responses(t,{"keywords/test/days":{...report,sections:[
        {key:"rank-matrix",title:"逐日排名對照",columns:[{key:"rank",label:"名次"}],rows:[{rank:1}]},
        {key:"daily-metrics",title:"每日總量與缺漏",columns:[{key:"date",label:"日期"}],rows:[
            {date:"2026-10-10",status:"malformed-terms"},{date:"2026-10-11",status:"available"},
        ]},
    ]}},{appliedDiff:false,requestedDiff:true});
    const html=await render("/keywords/test/days");
    assert.match(html,/無法跨日比較，僅顯示當日原值。.*有效資料 1 \/ 2 天/s);
    assert.doesNotMatch(html,/差值 =|計入分母/);
});

test("cloud heading uses the actual short and long periods",async t=>{
    responses(t,{"tags/7/cloud":report},{days:7,longDays:30});
    assert.match(await render("/tags/7/cloud"),/短期 7 天 · 長期 30 天/);
});

test("live comparison uses the effective metric and keeps both series when every day is missing",async t=>{
    const comparison=(type:string,value:number|null)=>{
        const points=[{time:"2026-10-10",value},{time:"2026-10-11",value:null}];
        return {...report,filters:[{key:"type",type:"select",value:type,label:"度量",options:[{value:type,label:"原選項"}]}],
            columns:[{key:"value",kind:"number",label:"原欄名"}],rows:[{value}],total:1,
            series:["甲","乙"].map(name=>({name,points,unit:type==="tags_video"?"部":"人次"}))};
    };
    responses(t,{"groups/words/live":comparison("tags_views",null),"keywords/word/live/trends":comparison("tags_video",0)});
    const empty=await render("/groups/words/live");
    assert.match(empty,/每天 1 點，共 2 個時點/);
    assert.match(empty,/七日在線峰值加總.*每天只取最高的一小時.*前 6 天/s);
    assert.match(empty,/所列 2 組.*展開查看各組與逐日數值.*甲.*乙/s);
    const zero=await render("/keywords/word/live/trends");
    assert.match(zero,/七日直播影片數峰值加總.*同一影片跨日可重複計入/s);
    assert.doesNotMatch(zero,/原欄名|原選項|均無有效觀測/);
});

test("the live day and period views stay distinct and the trend links to the matching video",async t=>{
    const period={...report,title:"直播期間排行",description:"觀測日期 2026-10-11"};
    responses(t,{"live/days":period,"live/periods":period,"live/videos/FixtureLive/trend":{...report,title:"FixtureLive"},
        "videos/FixtureLive":{video:{id:"FixtureLive",title:"交通現場直播"}}});
    assert.match(await render("/live/days"),/每日直播排行.*觀測日期 2026-10-11/);
    assert.match(await render("/live/periods"),/直播期間排行.*觀測日期 2026-10-11/);
    assert.match(await render("/live/videos/FixtureLive/trend"),/交通現場直播 · 直播趨勢.*href="\/videos\/FixtureLive".*返回影片 · FixtureLive/);
});

test("prompt previews explain disabled generation and preserve escaped raw input even with no events",async t=>{
    const data={title:"預覽",sourceCount:2,sourceLimit:120,omitted:0,bounds:{min:3,max:7},promptVersion:"example",
        prompt:"</textarea><script>inert</script>",schema:{type:"object"},notes:[],blocked:"insufficient_source_for_contract"};
    responses(t,{"channels/1/prompt":data,"ai/days/prompt":{...data,media:[],sourceCount:0,blocked:"no_source_events"}},
        {channelId:1,channelTitle:"甲台"});
    const channel=renderToStaticMarkup(await PromptPreview(props("/channels/1/prompt")));
    assert.match(channel,/甲台 · AI 讀取資料.*已納入 2 支影片.*最低事件數（3 則）/s);
    const daily=renderToStaticMarkup(await AiDayPromptBoard(props("/ai/days/prompt")));
    assert.match(daily,/模擬結果<\/h2><p role="status"[^>]*>.*沒有符合條件的媒體事件.*至少須引用 2 支影片/s);
    assert.match(daily,/<details>.*condition=all.*type=oneday.*limit=120.*blocked=no_source_events/s);
    for(const html of [daily,channel]){
        assert.match(html,/<details>.*完整提示詞.*&lt;script&gt;.*<details>.*輸出資料格式（JSON）.*object/s);
        assert.doesNotMatch(html,/<script>inert/);
    }
});

test("unnamed taxonomy conditions remain explicit without dropping category links or coverage",async t=>{
    const tag={key:"tag",label:"分類"};
    responses(t,{
        "groups/media":{...report,columns:[{key:"filter",label:"分類條件"}],rows:[{filter:"全部包含：分類 #53、分類 #98765、已知分類"}],total:1},
        "live/trends/daily":{...report,columns:[tag],rows:[{tag:{value:"3",href:"/tags/3/channels"}}],total:1,
            sections:[{title:"七日視窗覆蓋",columns:[tag],rows:[{tag:"3"}]}]},
    });
    assert.match(await render("/groups/media"),/全部包含：旺中（#53）、分類 #98765（名稱無法取得）、已知分類/);
    assert.match(await render("/live/trends/daily"),/重新讀取分類.*七日視窗覆蓋.*泛藍（#3）.*href="\/tags\/3\/channels".*泛藍（#3）/s);
});

test("live rankings retain the peak date, evidence and zero on mobile, including missing category values",async t=>{
    const columns=[{key:"video",label:"影片"},{key:"peak",label:"實測峰值在線",kind:"number"},
        {key:"tags",label:"頻道分類"},{key:"date",label:"峰值日期",kind:"date"},{key:"trend",label:"歷史觀測"}];
    const rows=[{video:{value:"完整影片名稱",href:"/videos/X"},peak:0,tags:"",date:"2026-10-11",trend:{value:"查看觀測",href:"/live/videos/X/trend"}}];
    responses(t,{"live/periods":{...report,columns,rows,total:1}});
    const html=await render("/live/periods");
    assert.match(html,/max-sm:grid-cols-2/);
    assert.match(html,/完整影片名稱.*data-label="實測峰值在線"[^>]*>0<.*data-label="頻道分類".*無觀測值.*data-label="峰值日期".*2026-10-11.*href="\/live\/videos\/X\/trend"/s);
});

test("live vocabulary distinguishes requested days and usable source days from the ranking size",async t=>{
    const section={key:"daily-source-totals",title:"每日來源與覆蓋",columns:[{key:"state",label:"來源狀態"}],
        rows:[{state:"已觀測"},{state:"無來源"}]};
    responses(t,{"live/tags":{...report,sections:[section]}});
    const html=await settledRender("/live/tags");
    assert.match(html,/沒有可排行的直播詞彙.*排行詞彙共 0 個。查詢 2 日，來源已觀測 1 日.*每日來源與覆蓋.*2 個查詢日.*無來源/s);
    assert.match(html,/改看其他報表.*href="\/live\/days"[^>]*>.*每日直播排行.*尚未核對/s);
    assert.doesNotMatch(html,/2 筆/);
});

test("cloud and event history explain missing sections without suggesting date controls",async t=>{
    const empty=(title:string,key?:string)=>({...report,sections:[{title,key,columns:[],rows:[]}]});
    responses(t,{"channels/8/cloud":empty("短期原始權重","short"),"ai/events/8/history":empty("編輯已審核的事件關聯")});
    const cloud=await settledRender("/channels/8/cloud"), history=await settledRender("/ai/events/8/history");
    assert.match(cloud,/尚無可顯示的短期詞彙權重/);
    assert.match(history,/尚無經編輯審核的事件關聯/);
    assert.doesNotMatch(cloud+history,/請調整日期/);
});

test("query bounds and chart axes include gaps, showing whether the final day was plotted",async t=>{
    const from="2026-01-01", to="2026-01-03";
    const points=[from,"2026-01-02",to].map(time=>({time,value:null}));
    const trend=(length:number)=>({...report,series:[{name:"甲",unit:"次",points:points.slice(0,length)}]});
    responses(t,{"tags/3/trends":trend(3),"live/trends/daily":{...trend(2),filters:[
        {key:"from",type:"text",value:"year"},{key:"to",type:"date",value:to},{key:"days",type:"number",value:"7"},
        {key:"today",type:"select",value:"0",label:"圖表納入結束日",options:[{label:"不納入（預設）",value:"0"}]}],
        tabRows:[{label:"期間",items:[{label:"一週",href:"/live/trends/daily?days=7&type=count_videos"}]},
            {label:"觀測度量",items:[{active:true,label:"直播影片數",href:"/live/trends/daily?type=count_videos"}]}]}},{from,to});
    assert.match(await settledRender("/tags/3/trends"),/沒有七日趨勢值.*3 個時點/s);
    const live=await renderSettled(await ExpandedReport({...props("/live/trends/daily"),search:{from:"year",to,type:"count_videos"}}));
    assert.match(live,/<details class="group\/applied mb-4.*已套用.*<span class="whitespace-nowrap">2026-01-01<\/span> 至 <span class="whitespace-nowrap">2026-01-03<\/span>（共 3 日） · 年初至結束日.*直播影片數.*圖表不納入結束日.*<\/summary>.*name="type" value="count_videos".*name="from" value="year"/s);
    assert.match(live,/aria-label="期間快捷".*最近來源日.*href="\/live\/trends\/daily\?days=7&amp;type=count_videos".*一週/s);
    assert.doesNotMatch(live,/aria-label="期間"|name="days"/);
    assert.match(live,/（共 3 日）.*圖表不納入結束日.*圖表到 2026-01-02，未納入結束日 2026-01-03/s);
});

test("group periods exclude the boundary and separate the last rolling value from the end date",async t=>{
    const series=[{name:"甲",unit:"次",points:[{time:"2026-01-01",value:0},{time:"2026-01-02",value:null}]}];
    const ranking=(viewsKnownDays:number)=>({...report,total:1,rows:[{viewsKnownDays,videosKnownDays:0}]});
    responses(t,{"groups/a/trends":{...report,series},"groups/a/ranking":ranking(1),
        "groups/b/ranking":ranking(2),"groups/c/ranking":ranking(0)},
        {from:"2025-12-31",to:"2026-01-02",startBoundary:"exclusive",requestedDays:2});
    assert.match(await settledRender("/groups/a/trends"),/<h1.*趨勢日期 2026-01-01 至 2026-01-02 · 共 2 日.*台北時間 · 有值的七日趨勢截至 2026-01-01.*<\/header>/s);
    assert.match(await settledRender("/groups/a/ranking"),/排行期間 2026-01-01 至 2026-01-02.*台北時間 · 未提供最後有值日期/s);
    assert.match(await settledRender("/groups/b/ranking"),/排行資料截至 2026-01-02/);
    assert.match(await settledRender("/groups/c/ranking"),/期間內無有效排行數值/);
});

test("descending people matrices keep the correct inclusive endpoints",async t=>{
    const dates=["2026-10-11","2026-10-10","2026-10-09"];
    responses(t,{"channels/8/people":{...report,
        sections:[{key:"people-matrix",columns:[{key:"date",label:"日期"}],rows:dates.map(date=>({date})),title:"矩陣"}],
        sourceAvailability:dates.map((date,i)=>({date,status:["pending","partial","observed"][i]}))},
        "channels/9/people":{...report,period:{from:"2026-02-30",to:"2026-03-02"}}});
    assert.match(await render("/channels/8/people"),/分析期間 2026-10-09 至 2026-10-11 · 共 3 日.*台北時間 · 可用分析截至 2026-10-10/s);
    assert.doesNotMatch((await render("/channels/9/people")).split("</header>")[0],/分析期間|可用分析截至/);
});

test("equal bounds count once despite the group's normally exclusive start",async t=>{
    responses(t,{"groups/a/ranking":report},{from:"2026-10-11",to:"2026-10-11",startBoundary:"exclusive"});
    assert.match(await render("/groups/a/ranking"),/排行期間 2026-10-11 至 2026-10-11 · 共 1 日/);
});

test("empty groups share one disclosure with all values, live zero and negative points take priority",async t=>{
    const series=["甲","乙","丙"].map(name=>({name,unit:"次",points:[{time:"2026-10-11",value:null}]}));
    const empty={...report,series};
    responses(t,{"groups/main/trends":empty,"live/groups/main/hours":empty,"keywords/test/groups/trends":empty,
        "live/hours":{...report,series:[...series,{name:"有效",unit:"次",points:[{time:"2026-10-09",value:-1},{time:"2026-10-10",value:0}]}]}});
    for(const path of ["/groups/main/trends","/live/groups/main/hours","/keywords/test/groups/trends"]) {
        const html=await settledRender(path);
        assert.match(html,/所列 3 組.*甲、乙、丙.*展開查看各組與逐[日時]數值/s);
        assert.equal((html.match(/無觀測值/g)??[]).length,3);
        assert.doesNotMatch(html,/這個期間尚無有效觀測值|role="img"/);
    }
    const mixed=await settledRender("/live/hours");
    assert.match(mixed,/role="img" aria-label="有效".*2 筆有效觀測.*另有 3 組.*逐時數值/s);
    // The hourly page names its series by date: what is missing there are days.
    const dates=series.map((item,i)=>({...item,name:`2026-10-0${i+4}`}));
    responses(t,{"live/hours":{...report,series:dates}});
    assert.match(await settledRender("/live/hours"),/所列 3 天沒有任何有效觀測.*2026-10-04<\/span>、<span class="whitespace-nowrap">2026-10-05<\/span>、.*展開查看各天的逐時數值/s);
});

test("moving estimates offer real cumulative observations and only usable API modes",async t=>{
    const trend={...report,filters:[{key:"mode",type:"select",value:"moving",label:"呈現方式",options:[{label:"七日移動估計",value:"moving"}]}],
        rows:[{date:"2026-10-09",views:0},{date:"2026-10-10",views:null},{date:"2026-10-11",views:4}],
        columns:[{key:"date",label:"日期"},{key:"views",label:"累計實測觀看",kind:"number"}],total:3,
        series:[{name:"七日移動估計",unit:"次",points:[{time:"2026-10-09",value:null}]}],
        metrics:[{label:"有效累計觀看觀測",value:2},{label:"相鄰日實測差",value:0},{label:"估計可用",value:0}]};
    responses(t,{"channels/8/trends":trend,
        "channels/11/trends":{...trend,filters:[{...trend.filters[0],value:"orig"}],series:[{...trend.series[0],name:"原始觀看差"}]},
        "channels/9/trends":{...trend,total:8,metrics:[{label:"估計可用",value:2}]},
        "channels/10/trends":{...trend,series:[{...trend.series[0],points:[{time:"2026-10-09",value:10}]}]}});
    const html=await render("/channels/8/trends");
    assert.match(html,/2 日累計觀看紀錄.*連續 7 天.*累計實測觀看（2 日）.*2026-10-11<\/dt><dd[^>]*>4 次.*七日移動估計數值表格.*相鄰日實測差/s);
    assert.doesNotMatch(html,/切換至|這個期間尚無有效觀測值/);
    assert.match(await render("/channels/11/trends"),/原始觀看差暫無可用數值.*相鄰兩天.*累計實測觀看（2 日）/s);
    const paged=renderToStaticMarkup(await ExpandedReport({...props("/channels/9/trends"),search:{from:"2026-10-01",offset:"3"}}));
    assert.match(paged,/本頁累計實測觀看（2 日）.*href="\/channels\/9\/trends\?from=2026-10-01&amp;offset=3&amp;mode=pred"/s);
    assert.doesNotMatch(await render("/channels/10/trends"),/暫無可用數值|累計實測觀看（/);
});

test("history cards retain source links and IDs, and group directory names wrap",async t=>{
    const history={...report,columns:[{key:"date",kind:"date",label:"日期"},{key:"event",label:"來源議題"},
        {key:"dailyId",kind:"number",label:"每日來源編號"},{key:"periodId",kind:"number",label:"跨日分析編號"}],
        rows:[{date:"2026-10-11",event:{value:"交通",href:"/ai/events/900"},dailyId:990001,periodId:null}],total:1};
    responses(t,{"ai/events/8/history":history,"ai/days/8/events/history":history,
        groups:{...report,columns:[{key:"group",label:"群組"}],rows:[{group:{value:"完整的長名稱",href:"/groups/test"}}],total:1}});
    for(const path of ["/ai/events/8/history","/ai/days/8/events/history"])
        assert.match(await render(path),/max-sm:grid-cols-2.*href="\/ai\/events\/900".*交通.*每日來源編號.*#990001.*跨日分析編號.*無觀測值/s);
    assert.match(await render("/groups"),/first-child_\.truncate\]:whitespace-normal.*完整的長名稱/s);
});

test("empty comparisons fold the original table and distinguish rolling coverage from the time axis",async t=>{
    const dates=Array.from({length:30},(_,i)=>new Date(Date.UTC(2026,8,12+i)).toISOString().slice(0,10));
    const series=["甲","乙"].map(name=>({name,unit:"次",points:dates.map(time=>({time,value:null}))}));
    const date={key:"date",kind:"date",label:"日期"};
    const metric=(key:string,label=key)=>({key,label,kind:"number"});
    const live={...report,series,total:60,limit:30,columns:[date,{key:"term",label:"詞彙"},{key:"group",label:"群組"},
        metric("value"),metric("observedDays","有快取日數")],
        rows:dates.map(date=>({date,term:"交通",group:"甲",value:null,observedDays:0}))};
    const comparison={...report,series,total:30,columns:[date,metric("series_0_0"),metric("series_0_0：日數")],
        rows:dates.map(date=>({date,series_0_0:null,"series_0_0：日數":0}))};
    const groups={...report,series,total:30,columns:[date,metric("甲"),metric("乙")],rows:dates.map(date=>({date,甲:null,乙:null}))};
    const hourly={...groups,columns:[{key:"hour",label:"台北時間"},metric("甲"),metric("乙")],rows:[{hour:"00",甲:null,乙:null}],total:1};
    responses(t,{"groups/words/live":live,"keywords/test/live/trends":live,"keywords/test/groups/trends":comparison,
        "tags/compare":comparison,"groups/main/trends":groups,"live/groups/media/hours":hourly});
    for(const path of ["/groups/words/live","/keywords/test/live/trends","/keywords/test/groups/trends",
        "/tags/compare","/groups/main/trends","/live/groups/media/hours"]){
        const html=await settledRender(path);
        assert.match(html,/<details class="mt-6 min-w-0"><summary[^>]*>觀測明細.*?<\/summary>.*?<table.*?無觀測值.*?<\/table>.*?<\/details>/s,path);
        assert.doesNotMatch(html,/快取日數|<h2[^>]*>觀測資料/);
        if(path.includes("live/trends")||path.endsWith("/live")){
            assert.match(html,/共 30 個時點.*觀測明細.*本頁 30 筆.*每點回看 7 天，其中有資料 0 天.*交通.*2026-10-11/s);
            assert.match(html,/offset=30/);
        } else if(path.includes("compare")||path.includes("keywords")) {
            assert.match(html,/共 30 個時點.*每點回看 7 天，其中有資料 0 天/s);
        } else assert.doesNotMatch(html,/其中有資料 0 天/);
    }
});

test("a zero, another metric, or a value in a different series keeps the table open",async t=>{
    const series=["甲","乙"].map(name=>({name,unit:"次",points:[{time:"2026-10-11",value:null}]}));
    const data={...report,series,total:1,columns:[{key:"date",label:"日期"},{key:"value",label:"觀看",kind:"number"},
        {key:"videos",label:"影片",kind:"number"}],rows:[{date:"2026-10-11",value:null,videos:null}]};
    responses(t,{
        "groups/words/live":{...data,rows:[{...data.rows[0],value:0}]},
        "tags/1/trends":{...data,rows:[{...data.rows[0],videos:{value:0,href:"/tags/1/videos"}}]},
        "tags/2/trends":{...data,rows:[{...data.rows[0],videos:3}]},
        "groups/main/trends":{...data,series:[series[0],{...series[1],points:[{time:"2026-10-11",value:0}]}]},
    });
    for(const path of ["/groups/words/live","/tags/1/trends","/tags/2/trends","/groups/main/trends"]){
        const html=await settledRender(path);
        assert.match(html,/<h2[^>]*>觀測資料<\/h2>.*?<table/s,path);
        assert.doesNotMatch(html,/觀測明細/);
        if(path==="/tags/1/trends")assert.match(html,/href="\/tags\/1\/videos"[^>]*>0<\/a>/);
    }
});

test("filter summaries use the applied duration, result cap and inclusive range without changing controls",async t=>{
    const field=(key:string,value:string,label=key,type="number")=>({key,label,value,type});
    const from=field("from","","開始日期","date"),to=field("to","","結束日期","date");
    const type=field("type","觀看");
    const period=[field("days","7"),field("today","1","結束日往前幾天"),from,to,type];
    responses(t,{
        "live/continuous":{...report,filters:[field("hours","8","持續超過幾小時（1–168）"),from,to,field("days","5")]},
        "live/tags":{...report,filters:[{...from,value:"2026-10-04"},{...to,value:"2026-10-11"},type,field("limit","100","顯示筆數（1–200）")]},
        "tags/1/trends":{...report,filters:period},
        "tags/2/trends":{...report,filters:[...period.slice(0,3),{...to,value:"2026-10-11"},type]},
    });
    const duration=await settledRender("/live/continuous"),tags=await settledRender("/live/tags"),trend=await settledRender("/tags/1/trends");
    assert.match(duration,/持續超過 8 小時.*<\/summary>.*持續超過幾小時（1–168）.*name="hours" value="8"/s);
    assert.match(tags,/<span class="whitespace-nowrap">2026-10-04<\/span> 至 <span class="whitespace-nowrap">2026-10-11<\/span> · 觀看 · 最多 100 筆.*<\/summary>.*顯示筆數（1–200）.*name="limit" value="100"/s);
    assert.match(trend,/含結束日共 8 天 · 結束日往前 1 天.*<\/summary>.*結束日往前幾天.*name="today" value="1"/s);
    assert.doesNotMatch(await settledRender("/tags/2/trends"),/含結束日共 8 天|結束日往前 1 天/);
    // The dates read lead, and the relative settings that chose them follow.
    responses(t,{"tags/1/trends":{...report,filters:period}},{from:"2026-10-03",to:"2026-10-10"});
    assert.match(await settledRender("/tags/1/trends"),/已套用<\/span><span[^>]*><span class="whitespace-nowrap">2026-10-03<\/span> 至 <span class="whitespace-nowrap">2026-10-10<\/span> · 含結束日共 8 天 · 結束日往前 1 天/);
    // Categories filter the trend although its API does not list them as filters.
    const chosen=await renderSettled(await ExpandedReport({...props("/tags/1/trends"),search:{tagid:"1",or:"2"}}));
    assert.match(chosen.match(/已套用.*?<\/summary>/s)![0],/分類全符合 #1 · 分類任一符合 #2/);
    // A start later than the default end is swapped by the API: name the date typed in beside the dates read.
    responses(t,{"tags/1/trends":{...report,filters:[field("days","7"),{...from,value:"2026-10-11"},to,type]}},{from:"2026-10-10",to:"2026-10-11"});
    assert.match((await settledRender("/tags/1/trends")).match(/已套用.*?<\/summary>/s)![0],/2026-10-10<\/span> 至 .*開始日期 .*2026-10-11/);
    // 今年起 ignores a start date sent with it, so only the dates actually read are named.
    responses(t,{"tags/1/trends":{...report,filters:[field("days","year"),{...from,value:"2026-05-01"},{...to,value:"2026-06-01"},type]}},{from:"2026-01-01",to:"2026-06-01"});
    const year=(await settledRender("/tags/1/trends")).match(/已套用.*?<\/summary>/s)![0];
    assert.match(year,/2026-01-01<\/span> 至 <span[^>]*>2026-06-01<\/span> · 從年初開始/);assert.doesNotMatch(year,/2026-05-01/);
});

test("sparse rankings illustrate a sign reversal with API values and preserve the matrix order and links",async t=>{
    const dates = Array.from({length:8},(_,i)=>`2026-10-${String(i+4).padStart(2,"0")}`);
    const daily = dates.map((date,i)=>({date,status:i<6?"unavailable":"available",statusLabel:i<6?"尚無快取":"已有快取",views:i<6?null:i-6}));
    const cells = {
        [dates[6]]:{value:"交通",href:"/keywords/traffic/videos",detail:"差值 1.375 · 當日 2 · 期間合計 5"},
        [dates[7]]:{value:"交通",href:"/keywords/traffic/videos",detail:"差值 2.375 · 當日 3 · 期間合計 5"},
    };
    const sections = [
        {key:"rank-matrix",title:"逐日排名對照",columns:[{key:"rank",label:"名次",kind:"number"},...dates.map(key=>({key,label:key}))],rows:[{rank:1,...cells}]},
        {key:"daily-metrics",title:"每日總量與缺漏",columns:[{key:"date",label:"日期"},{key:"statusLabel",label:"來源狀態"}],rows:daily},
    ];
    const data = {...report,sections,columns:[{key:"term",label:"詞彙"},{key:"value",label:"相對期間平均差",kind:"number"},
        {key:"dailyValue",label:"當日原值",kind:"number"},{key:"periodTotal",label:"該詞期間合計",kind:"number"}],total:2,rows:[
        {date:dates[7],term:"交通",dailyValue:3,periodTotal:5,value:2.375},
        {date:dates[6],term:"交通",dailyValue:2,periodTotal:5,value:1.375},
    ]};
    responses(t,{"tags/3/days":data,"tags/4/days":{...data,rows:[{...data.rows[1],periodTotal:null}]}},{appliedDiff:true});
    const html = renderToStaticMarkup(await ExpandedReport({...props("/tags/3/days"),
        search:{from:dates[0],to:dates[7],diff:"1",type:"tags_result",or:"4,5",limit:"20",offset:"20"}}));
    assert.match(html,/先看當日原值，名次仍按差值排列。.*href="\/tags\/3\/days\?from=2026-10-04&amp;to=2026-10-11&amp;diff=0&amp;type=tags_result&amp;or=4%2C5&amp;limit=20&amp;offset=20".*改按當日原值排名/s);
    assert.match(html,/checked="".*只看有排名日（2 \/ 8 天）.*每日總量與缺漏.*checked="".*只看有值日（2 \/ 8 天）/s);
    assert.equal(html.match(/<th [^>]*data-date-gap="true"/g)?.length,6);
    assert.equal(html.match(/<tr [^>]*data-date-gap="true"/g)?.length,6);
    assert.match(html,/<th [^>]*data-date-gap="true"[^>]*>2026-10-04<.*2026-10-10.*2026-10-11/s);
    assert.match(html,/有效資料 2 \/ 8 天.*等同把缺日計為 0.*<details>.*2026-10-10「交通」.*2 −（5 ÷ 8）＝ \+1\.375.*只除以有資料的 2 天，差值約為 -0\.5.*<\/details>/s);
    const matrix=html.match(/<table.*?<\/table>/s)![0];
    assert.match(matrix,/href="\/keywords\/traffic\/videos".*<strong[^>]*>當日原值 2<.*差值 \+1\.375.*期間合計 5.*若只除以有資料的 2 天，差值約為 -0\.5，正負反轉.*當日原值 3.*差值 \+2\.375.*期間合計 5.*若只除以有資料的 2 天，差值約為 \+0\.5</s);
    assert.equal(matrix.match(/正負反轉/g)?.length,1);
    assert.doesNotMatch(matrix,/按 8 天|缺 6 天等同計 0/);
    assert.match(html,/每日總量與缺漏.*缺少資料.*有資料.*差值按期間 8 天計算 · 有效資料 2 天/s);
    assert.match(html,/差值按期間 8 天計算.*data-label="當日原值"[^>]*>3<.*data-label="相對期間平均差"[^>]*>2\.375<.*data-label="當日原值"[^>]*>2</s);
    assert.doesNotMatch(html,/尚無快取|已有快取/);
    const missing = await render("/tags/4/days");
    assert.match(missing,/正負可能相反/);
    assert.doesNotMatch(missing,/2026-10-10「交通」|差值約為|只除以/);
});

test("empty group rankings widen the exclusive period without dropping other filters or hiding a measured zero",async t=>{
    const rows = ["甲","乙"].map(group=>({group,views:null,viewsMedian:null,videos:null,videosMedian:null,
        viewsKnownDays:0,videosKnownDays:0,observedDays:0,requestedDays:7}));
    const ranking = {...report,rows,total:2,columns:[{key:"group",label:"分組"},{key:"views",label:"觀看",kind:"number"}]};
    responses(t,{"groups/media/ranking":ranking,"groups/zero/ranking":{...ranking,rows:[rows[0],{...rows[1],views:0}]},
        "groups/partial/ranking":{...ranking,total:3}},
        {from:"2026-10-04",to:"2026-10-11",startBoundary:"exclusive",requestedDays:7});
    const html = await renderSettled(await ExpandedReport({...props("/groups/media/ranking"),
        search:{type:"views",days:"7",today:"3",from:"2026-10-04",to:"2026-10-11",offset:"0"}}));
    assert.match(html,/2 組都沒有可比較的數值，無法排名.*不能視為零.*順序不代表名次/s);
    assert.match(html,/href="\/groups\/media\/ranking\?type=views&amp;days=30&amp;today=3&amp;from=2026-09-11&amp;to=2026-10-11"/);
    assert.match(html,/<details [^>]*><summary[^>]*>觀測明細.*2 筆.*<table.*甲.*乙.*<\/table>.*<\/details>/s);
    for(const path of ["/groups/zero/ranking","/groups/partial/ranking"]) {
        const open = await settledRender(path);
        assert.match(open,/<h2[^>]*>觀測資料<\/h2>.*<table/s);
        assert.doesNotMatch(open,/無法排名|期間內無有效排行數值|觀測明細/);
    }
});

test("candidate gaps keep the date, selected metric, safe navigation, cards and source rows accessible",async t=>{
    const base = "mayor/cities/taipei/people/";
    const rows = ["泛藍","泛綠","泛紅","泛白"].map(name=>({name,kind:"分類日觀測",source:"2026-10-10",
        views:null,videos:null,importance:null,change:null}));
    const metrics = [{label:"已觀測單日量",value:null},{label:"七日已觀測原始量",value:null,detail:"0/28 個分類日桶"},
        {label:"七日已觀測名單占比",value:null,unit:"%"},{label:"本頁來源影片",value:0,unit:"部"}];
    const data = {...report,rows,total:4,columns:[{key:"name",label:"分類／影片"},{key:"views",label:"觀看引用",kind:"number"}],metrics,
        filters:[{key:"date",label:"日期",type:"date",value:"2026-10-10"},
            {key:"type",label:"觀測度量",type:"select",value:"tags_video",options:[{label:"影片引用",value:"tags_video"}]}],
        navigation:[{label:"前一日",href:"/"+base+"test/days/2026-10-09?type=tags_video"},
            {label:"同日縣市觀測",href:"/mayor/cities/taipei?from=2026-10-10&to=2026-10-10&type=tags_video"},
            {label:"unsafe",href:"javascript:alert(1)"}]};
    responses(t,{[base+"test/days/2026-10-10"]:data,[base+"test"]:data,
        [base+"zero"]:{...data,rows:[{...rows[0],importance:0},...rows.slice(1)]},
        [base+"week"]:{...data,metrics:metrics.map((m,i)=>i===1?{...m,value:0}:m)},
        [base+"video"]:{...data,total:5,rows:[...rows,{kind:"來源影片",name:{value:"來源",href:"/videos/abc"}}]}},
        {rollingObservedBuckets:0});
    for(const path of ["/"+base+"test/days/2026-10-10","/"+base+"test"]) {
        const html=await render(path);
        assert.match(html,/2026-10-10 的 4 個分類都缺少觀測值.*影片引用無法與前一日比較.*近 7 天也沒有分類紀錄.*缺值不代表沒有人提及/s);
        assert.match(html,/href="\/mayor\/cities\/taipei\/people\/test\/days\/2026-10-09\?type=tags_video".*同日縣市觀測/s);
        assert.match(html,/<details [^>]*><summary[^>]*>觀測明細.*4 筆.*已觀測單日量.*0\/28 筆紀錄（4 類 × 7 天）.*本頁來源影片.*<table.*泛藍.*泛白.*<\/details>/s);
        assert.match(html,/href="\/mayor\/cities\/taipei\/people\/test\/days\/2026-10-03\?type=tags_video".*上週同日 2026-10-03/s);
        assert.match(html,/href="\/mayor\/cities\/taipei\?type=tags_video&amp;from=2026-09-11&amp;to=2026-10-10".*30 天縣市觀測/s);
        assert.doesNotMatch(html,/javascript:alert|0\/28 個分類日桶|最近有資料/);
    }
    for(const key of ["zero","week","video"]) {
        const html=await render("/"+base+key);
        assert.doesNotMatch(html,/個分類都缺少觀測值|觀測明細/);
        assert.match(html,/<h2[^>]*>觀測資料<\/h2>.*<table/s);
        assert.match(html,/aria-label="切換人物觀測日期".*上週同日 2026-10-03/s);
        if(key==="video")assert.match(html,/href="\/videos\/abc"/);
    }
});

test("rolling tables retain measured zeros and all dates, without counting coverage itself as a measurement",async t=>{
    const columns=[{key:"date",kind:"date",label:"日期"},{key:"views",kind:"number",label:"累計觀看"},
        {key:"videos",kind:"number",label:"影片數"},{key:"observedDays",kind:"number",label:"有快取日數"}];
    const rows=[{date:"2026-10-09",views:null,videos:null,observedDays:0},
        {date:"2026-10-10",views:0,videos:null,observedDays:1},
        {date:"2026-10-11",views:null,videos:2,observedDays:1}];
    responses(t,{"tags/3/trends":{...report,columns,rows,total:30},"tags/4/trends":{...report,columns,rows:[rows[0]],total:1}});
    const html=await render("/tags/3/trends");
    assert.match(html,/只看有值日（2 \/ 3 天）.*<tr data-date-gap="true".*2026-10-09.*無觀測值.*2026-10-10.*data-label="累計觀看"[^>]*>0<.*2026-10-11/s);
    assert.equal(html.match(/<tr data-date-gap/g)?.length,1);
    assert.doesNotMatch(await render("/tags/4/trends"),/只看有值日/);
});

test("raw keyword rankings keep a measured zero and do not duplicate the score or infer a different divisor",async t=>{
    const date="2026-10-10",sections=[
        {key:"rank-matrix",title:"逐日排名對照",columns:[{key:"rank",label:"名次"},{key:date,label:date}],
            rows:[{rank:1,[date]:{value:"交通",detail:"當日 0 · 當日 0 · 期間合計 4"}}]},
        {key:"daily-metrics",title:"每日總量與缺漏",columns:[{key:"date",label:"日期"}],rows:[{date,status:"available"}]},
    ];
    responses(t,{"keywords/test/days":{...report,sections}},{appliedDiff:false,requestedDiff:false,comparableLineage:true});
    const html=await render("/keywords/test/days");
    assert.match(html,/按當日原值排名。.*href="\/keywords\/test\/days\?diff=1".*<strong[^>]*>當日原值 0<.*期間合計 4/s);
    assert.doesNotMatch(html,/當日 0 · 當日 0|差值 =|只看有排名日/);
});

function recording(t:TestContext,resolve:(path:string,params:URLSearchParams)=>{data:unknown;coverage:Record<string,unknown>}|null) {
    const calls:URL[]=[];
    t.mock.method(globalThis,"fetch",async(url:string)=>{
        const u=new URL(url);
        calls.push(u);
        const answer=resolve(u.pathname.split("/api/v1/")[1],u.searchParams);
        return answer ? Response.json({data:answer.data,meta:{schemaVersion:1,timezone:"Asia/Taipei",coverage:answer.coverage,
            warnings:[],requestedAt:"2026-10-11T05:00:00Z"}}) : new Response(null,{status:503});
    });
    return calls;
}

const datesOf = (from:string,n:number) => Array.from({length:n},(_,i)=>new Date(Date.parse(from)+i*86400000).toISOString().slice(0,10));
function dayResult(dates:string[],raw:boolean,terms=true,full=false) {
    const date=dates.at(-1)!, term=raw?"原值詞":"差值詞", dailyValue=raw?2:1.9, periodTotal=raw?5:1.9;
    const value=raw?dailyValue:dailyValue-periodTotal/dates.length;
    const detail=(raw?"當日 ":"差值 ")+value+" · 當日 "+dailyValue+" · 期間合計 "+periodTotal;
    const data:ReportData={...report,limit:1,total:terms?2:0,rows:terms?[{date,term,rank:1,dailyValue,periodTotal,value}]:[],
        columns:[{key:"term",label:"詞彙"},{key:"value",label:raw?"當日原值":"相對期間平均差",kind:"number"},
            {key:"dailyValue",label:"當日原值",kind:"number"},{key:"periodTotal",label:"期間合計",kind:"number"}],
        filters:[{key:"type",type:"select",value:"tags_video",label:"度量",options:[{value:"tags_video",label:"影片數"}]},
            {key:"diff",type:"select",value:raw?"0":"1",label:"排名方式",
                options:[{value:"0",label:"當日原值"},{value:"1",label:"相對期間平均差"}]}],
        sections:[
            {key:"rank-matrix",title:"逐日排名對照",columns:[{key:"rank",label:"名次"},...dates.map(key=>({key,label:key}))],
                rows:terms?[{rank:1,[date]:{value:term,detail}}]:[]},
            {key:"daily-metrics",title:"每日總量與缺漏",columns:[{key:"date",label:"日期"}],
                rows:dates.map((date,i)=>({date,status:full||i>=dates.length-2?"available":"unavailable"}))},
        ]};
    return {data,coverage:{appliedDiff:!raw,requestedDiff:!raw,comparableLineage:true,source:"urt_show_tag_date"}};
}


test("a sparse ranking without diff keeps the API's difference order on every page and offers the raw order",async t=>{
    const dates=datesOf("2026-10-04",8);
    const calls=recording(t,(_,q)=>dayResult(dates,q.get("diff")==="0"));
    const search={from:dates[0],to:dates[7],or:"4,5",type:"tags_video",limit:"1",offset:"0"};
    const html=renderToStaticMarkup(await ExpandedReport({...props("/tags/days"),search}));
    assert.equal(calls.length,1);
    assert.equal(calls[0].searchParams.has("diff"),false);
    assert.match(html,/名次仍按差值排列。.*diff=0".*改按當日原值排名.*差值詞/s);
    assert.doesNotMatch(html,/原值詞/);
    // The next page must ask for the same order as this one.
    const next=html.match(/href="([^"]*offset=1[^"]*)"/)![1]!;
    assert.equal(new URL(next.replaceAll("&amp;","&"),"https://example.com").searchParams.has("diff"),false);
});

test("explicit diff modes and complete rankings never trigger a second ranking read",async t=>{
    const calls=recording(t,(_,q)=>dayResult(datesOf("2026-10-04",8),q.get("diff")==="0",true,!q.has("diff")));
    for (const diff of ["1","0",undefined]) {
        const html=renderToStaticMarkup(await ExpandedReport({...props("/keywords/test/days"),search:{diff}}));
        assert.match(html,diff==="0"?/按當日原值排名。.*原值詞/s:/差值詞/);
        assert.doesNotMatch(html,/預設按當日原值/);
    }
    assert.equal(calls.length,3);
});


test("an empty day ranking links to the checked full interval only if ranked terms exist",async t=>{
    const calls=recording(t,(path,q)=>q.get("limit")==="1"
        ?dayResult(datesOf("2026-09-20",14),false,path==="tags/days")
        :dayResult(datesOf("2026-10-04",8),false,false));
    const search={type:"tags_video",tagid:"5",or:"1,3",not:"6",diff:"1",days:"7",today:"1",limit:"30",offset:"5"};
    const html=renderToStaticMarkup(await ExpandedReport({...props("/tags/days"),search}));
    assert.match(html,/2026-10-04 至 2026-10-11.*有效資料 2 \/ 8 天.*沒有可排行的詞彙.*tagid=5&amp;or=1%2C3&amp;not=6&amp;diff=1&amp;limit=30&amp;from=2026-09-20&amp;to=2026-10-03.*2026-10-03 有詞彙排名.*每日總量與缺漏/s);
    assert.doesNotMatch(html,/這個項目尚無觀測資料/);
    const totals=await render("/keywords/test/days");
    assert.match(totals,/已核對 2026-09-20 至 2026-10-03，14 天中 2 天有詞彙資料，排行共 0 筆。.*試查逐日排行（尚未查詢）.*2026-09-04 至 2026-09-19/s);
    assert.doesNotMatch(totals,/有詞彙排名/);
    assert.equal(calls.length,4);
    assert.deepEqual(Object.fromEntries(calls[1].searchParams),{type:"tags_video",tagid:"5",or:"1,3",not:"6",diff:"1",limit:"1",from:"2026-09-20",to:"2026-10-03"});
});

test("a confirmed daily video peak does not imply channel aggregates and preserves the filters on both links",async t=>{
    const calls=recording(t,(path,q)=>{
        const from=q.get("from")??"2026-10-04",to=q.get("to")??"2026-10-11";
        const rows=path==="live/days"?[{date:to,peak:400}]:[];
        return {data:{...report,rows,total:rows.length,description:"觀測期間 "+from+" 至 "+to},coverage:{from,to}};
    });
    const search={tagid:"5",q:"交通",not:"1",days:"7",offset:"20",limit:"20"};
    const html=renderToStaticMarkup(await ExpandedReport({...props("/live/channels"),search}));
    assert.equal(calls.length,3);
    assert.match(html,/觀測期間 2026-10-04 至 2026-10-11.*只加總日誌中大於零的峰值.*每日直播另採影片取樣.*試查頻道排行/s);
    assert.match(html,/僅查詢原期間最後 7 天。已核對 2026-10-05 至 2026-10-11.*2026-10-11 有影片峰值 400 人/s);
    assert.match(html,/href="\/live\/days\?tagid=5&amp;q=%E4%BA%A4%E9%80%9A&amp;not=1&amp;limit=20&amp;date=2026-10-11"[^>]*>改看 10\/11 每日直播<\/a>/);
    assert.match(html,/href="\/live\/days\?tagid=5&amp;q=%E4%BA%A4%E9%80%9A&amp;not=1&amp;limit=20&amp;from=2026-10-05&amp;to=2026-10-11".*查看已核對的區間/s);
    assert.doesNotMatch(html,/有頻道峰值|請調整日期或篩選條件/);
    for (const call of calls.slice(1)) {
        assert.equal(call.searchParams.get("limit"),"1");
        assert.equal(call.searchParams.get("q"),"交通");
        assert.equal(call.searchParams.has("offset"),false);
    }
});

test("each live report verifies its own peak field and a dated route leaves the original date behind",async t=>{
    const calls=recording(t,(path,q)=>{
        const from=q.get("from")??"2026-10-11",to=q.get("to")??"2026-10-11";
        const rows=!q.has("from")?[]:path==="live/channels"?[{peakDate:to,peak:50}]:[{date:to,peak:20}];
        return {data:{...report,total:rows.length,rows},coverage:{from,to,source:path==="live/channels"?"stored-log-row-peaks":"log"}};
    });
    assert.match(await render("/live/channels"),/2026-10-10 有頻道峰值.*2026-09-27 至 2026-10-10/s);
    const html=await render("/live/days/2026-10-11");
    assert.match(html,/href="\/live\/days\?from=2026-10-04&amp;to=2026-10-10".*2026-10-10 有影片峰值/s);
    assert.equal(calls.length,5);
});

test("group evidence respects the exclusive boundary and a measured zero",async t=>{
    const calls=recording(t,(_,q)=>{
        const from=q.get("from")??"2026-10-04";
        const rows=[{group:"甲",views:q.has("from")?0:null,videos:null,viewsKnownDays:q.has("from")?1:0,videosKnownDays:0}];
        return {data:{...report,total:1,rows},coverage:{from,to:"2026-10-11",startBoundary:"exclusive",requestedDays:q.has("from")?30:7}};
    });
    assert.match(await render("/groups/main/ranking"),/from=2026-09-11&amp;to=2026-10-11.*有排行數值.*2026-09-12 至 2026-10-11/s);
    assert.equal(calls.length,2);
});

test("candidate and city recovery label the observed metric and distinguish rolling dates from daily observations",async t=>{
    const calls=recording(t,(path,q)=>{
        const type="tags_video",date=q.has("limit")?"2026-10-03":"2026-10-11";
        const filters=[{key:"type",value:type,label:"度量",type:"select"},{key:"date",value:date,label:"日期",type:"date"}];
        if (path.includes("/people/")) {
            const metrics=[{label:"本頁來源影片",value:0},{label:"已觀測單日量",value:q.has("limit")?0:null}];
            const rows=[{kind:"分類日觀測",views:null,videos:null,importance:null,change:null}];
            return {data:{...report,filters,metrics,rows,total:1},coverage:{date,metric:type}};
        }
        const series=[{name:"甲",unit:"影片引用",points:[{time:date,value:q.has("limit")?0:null}]}];
        return {data:{...report,series,filters},coverage:{from:q.get("from"),to:q.get("to"),metric:type}};
    });
    const search={type:"tags_video",view:"share",offset:"0"};
    const city=renderToStaticMarkup(await ExpandedReport({...props("/mayor/cities/taipei"),search}));
    assert.match(city,/type=tags_video&amp;view=share&amp;from=2026-09-11&amp;to=2026-10-10".*2026-10-03 有七日趨勢值/s);
    assert.doesNotMatch(city,/有單日觀測/);
    const person=await render("/mayor/cities/taipei/people/test/days/2026-10-11");
    assert.match(person,/people\/test\/days\/2026-10-03\?type=tags_video".*人物觀測 · 有單日觀測.*2026-10-03/s);
    assert.equal(calls.length,4);
});


test("a failed live probe gives a dated retry without claiming a result or losing the search",async t=>{
    const calls=recording(t,(_,q)=>q.has("limit") ? null
        : {data:report,coverage:{from:"2026-10-11",to:"2026-10-11"}});
    const html=renderToStaticMarkup(await ExpandedReport({...props("/live/days/2026-10-11"),search:{q:"one",date:"2026-10-11"}}));
    assert.match(html,/2026-10-04 至 2026-10-10 未取得完整且相符的結果，無法確認。.*href="\/live\/days\?q=one&amp;from=2026-10-04&amp;to=2026-10-10".*重新查詢每日直播.*2026-10-04 至 2026-10-10/s);
    assert.doesNotMatch(html,/有影片峰值/);
    assert.equal(calls.length,2);
});

test("long group trend recovery checks only 30 previous dates and keeps the selected metric",async t=>{
    const calls=recording(t,(_,q)=>{
        const from=q.get("from")??"2025-10-10",to=q.get("to")??"2026-10-11";
        const series=[{name:"甲",unit:"部",points:[{time:to,value:q.has("limit")?0:null}]}];
        return {data:{...report,series},coverage:{from,to,startBoundary:"exclusive",metric:"count_videos",requestedDays:q.has("limit")?30:366}};
    });
    const html=renderToStaticMarkup(await ExpandedReport({...props("/groups/main/trends"),search:{type:"count_videos",days:"366"}}));
    assert.match(html,/type=count_videos&amp;days=30&amp;from=2025-09-10&amp;to=2025-10-10.*有七日趨勢值.*2025-09-11 至 2025-10-10/s);
    assert.equal(calls.length,2);
});

test("channel trend rows count only displayed measurements and preserve links, estimates, zeros and negative differences",async t=>{
    const columns=[{key:"date",label:"日期",kind:"date"},
        ...["dailyViews","movingEstimate","movingDays","views","videos","videoChange"].map(key=>({key,label:key,kind:"number"}))];
    const rows=datesOf("2026-10-06",6).map((date,i)=>({date,movingDays:i,
        dailyViews:i===1?{value:2,detail:"估計"}:null,views:i===3?{value:0,href:"/channels/8"}:null,
        videos:i===4?0:null,videoChange:i===5?-1:null,movingEstimate:null}));
    responses(t,{"channels/8/trends":{...report,columns,rows,total:12}});
    const html=await render("/channels/8/trends");
    assert.match(html,/checked="".*本頁只看有值日（4 \/ 6 天）.*完整時間軸.*取消勾選看全部/s);
    assert.equal(html.match(/<tr data-date-gap="true"/g)?.length,2);
    assert.match(html,/2026-10-06.*2026-10-07.*估計.*2026-10-08.*2026-10-09.*href="\/channels\/8"[^>]*>0<.*2026-10-10.*data-label="videos"[^>]*>0<.*2026-10-11.*data-label="videoChange"[^>]*>-1</s);
    for (const column of columns) assert.equal(html.split('data-label="'+column.label+'"').length-1,6);
});

test("daily totals and term details stay aligned in tables with shared status only on the filtered axis",async t=>{
    const dates=datesOf("2026-10-04",8);
    const calls=recording(t,()=>{
        const result=dayResult(dates,true),totals=result.data.sections![1];
        totals.columns=[{key:"date",kind:"date",label:"日期"},{key:"channels",kind:"number",label:"頻道數"},
            {key:"videos",kind:"number",label:"影片數"},{key:"views",kind:"number",label:"影片累計觀看"},{key:"statusLabel",label:"來源狀態"}];
        totals.rows=totals.rows.map((row,i)=>({...row,statusLabel:i<6?"尚無快取":"已有快取",videos:i<6?null:i-6,channels:null,views:i===7?1000000000:null}));
        result.data.columns.unshift({key:"date",kind:"date",label:"日期"});
        return result;
    });
    const html=renderToStaticMarkup(await ExpandedReport({...props("/tags/days"),search:{diff:"0"}}));
    const totals=html.slice(html.indexOf("每日總量與缺漏"));
    assert.match(totals,/只看有值日（2 \/ 8 天）.*有值日來源狀態 · 有資料.*<table.*頻道數.*影片數.*累計觀看.*data-shared-status="true".*缺少資料.*2026-10-10.*data-label="影片數"[^>]*>0<.*1,000,000,000.*觀測資料.*2026-10-11.*原值詞/s);
    assert.doesNotMatch(totals,/max-sm:grid-cols-2|table-stack|2026\/10\//);
    assert.equal(calls.length,1);
});

test("a prior group interval needs every group and every day to establish emptiness",async t=>{
    const calls=recording(t,(path,q)=>{
        const from=q.get("from")??"2026-10-04",to="2026-10-11",days=q.has("limit")?30:7;
        const times=datesOf(days===30?"2026-09-12":"2026-10-05",days);
        if (path.includes("partial") && days===30) times.splice(7,1);
        const series=["甲","乙"].map(name=>({name,unit:"次",points:times.map(time=>({time,value:null}))}));
        return {data:{...report,series},coverage:{from,to,startBoundary:"exclusive",metric:"total_views",requestedDays:days}};
    });
    assert.match(await settledRender("/groups/main/trends"),/已核對 2026-09-12 至 2026-10-11，2 組 × 30 天，七日趨勢有值 0 筆。.*<details[^>]*><summary[^>]*>試查其他期間（未確認有資料）.*試查群組趨勢（尚未查詢）.*2026-08-13 至 2026-09-11/s);
    const partial=await settledRender("/groups/partial/trends");
    assert.match(partial,/2026-09-12 至 2026-10-11 回傳 58 筆，日期或序列不完整，無法確認整段是否有值。.*重新查詢群組趨勢/s);
    assert.doesNotMatch(partial,/七日趨勢有值 0 筆|2026-08-13/);
    assert.equal(ownReads(calls,2),4);
});

test("a timeout cannot establish a missing ranking or an unchecked earlier window",async t=>{
    let calls=0;
    t.mock.method(globalThis,"fetch",async(url:string)=>{
        calls++;
        if (new URL(url).searchParams.has("limit")) return new Response(null,{status:504});
        const {data,coverage}=dayResult(datesOf("2026-10-04",8),false,false);
        return Response.json({data,meta:{schemaVersion:1,timezone:"Asia/Taipei",coverage,warnings:[],requestedAt:"2026-10-11T05:00:00Z"}});
    });
    const html=await render("/keywords/test/days");
    assert.match(html,/2026-09-20 至 2026-10-03 查詢逾時，無法確認。.*重新查詢逐日排行/s);
    assert.doesNotMatch(html,/已核對|尚未查詢|有詞彙排名|2026-09-04/);
    assert.equal(calls,2);
});

test("a complete negative city check counts points and a same-date person anchor never claims an earlier search",async t=>{
    const calls=recording(t,(path,q)=>{
        const type="tags_video",date="2026-10-11",filters=[{key:"type",value:type,label:"度量",type:"select"},{key:"date",value:date,label:"日期",type:"date"}];
        if (path.includes("/people/")) {
            const rows=["甲","乙","丙","丁"].map(name=>({name,kind:"分類日觀測",views:null,videos:null,importance:null,change:null}));
            const metrics=[{label:"已觀測單日量",value:null},{label:"七日已觀測原始量",value:null},{label:"本頁來源影片",value:0}];
            return {data:{...report,rows:q.has("limit")?rows.slice(0,1):rows,total:4,metrics,filters},
                coverage:{date,metric:type,rollingObservedBuckets:0}};
        }
        const from=q.get("from")??date,to=q.get("to")??date;
        const series=["甲","乙"].map(name=>({name,unit:"影片引用",points:datesOf(from,q.has("limit")?30:1).map(time=>({time,value:null}))}));
        return {data:{...report,series,filters},coverage:{from,to,metric:type}};
    });
    const city=await settledRender("/mayor/cities/taipei");
    assert.match(city,/已核對 2026-09-11 至 2026-10-10，2 組 × 30 天，七日趨勢有值 0 筆。.*試查 90 天.*含未查日期/s);
    assert.doesNotMatch(city,/有七日趨勢值|重新查詢/);
    const person=await settledRender("/mayor/cities/taipei/people/test/days/2026-10-11");
    assert.match(person,/已核對 2026-10-05 至 2026-10-11.*0 \/ 28 筆.*已核對人物預設日 2026-10-11，共 4 筆明細。與本頁同日，未另查其他單日報表。/s);
    assert.doesNotMatch(person,/有單日觀測|有七日觀測/);
    assert.equal(ownReads(calls),4);
});

test("only a complete empty group ranking offers a new unchecked range",async t=>{
    const calls=recording(t,(path,q)=>{
        const from=q.get("from")??"2026-10-04",days=q.has("limit")?30:7;
        const rows=["甲","乙"].map(group=>({group,views:null,videos:null,viewsMedian:null,videosMedian:null,
            viewsKnownDays:0,videosKnownDays:0,requestedDays:days}));
        if (days===30 && path.includes("partial")) rows.pop();
        return {data:{...report,rows,total:2},coverage:{from,to:"2026-10-11",startBoundary:"exclusive",requestedDays:days}};
    });
    const html=await settledRender("/groups/main/ranking");
    assert.match(html,/已核對 2026-09-12 至 2026-10-11，30 天共 2 組，排行有值 0 組。.*<details[^>]*><summary[^>]*>試查其他期間（未確認有資料）.*試查群組排行（尚未查詢）.*2026-08-13 至 2026-09-11/s);
    const partial=await settledRender("/groups/partial/ranking");
    assert.match(partial,/回傳 1 \/ 2 組，無法確認整段是否有值。.*重新查詢群組排行/s);
    assert.doesNotMatch(partial,/排行有值 0 組|2026-08-13/);
    assert.equal(ownReads(calls,2),4);
});

test("live calendar stays on the day report and drops only the old period and page",async t=>{
    const data={...report,rows:[{peak:333}],total:1,columns:[{key:"peak",label:"峰值"}],
        filters:[{key:"q",label:"搜尋",type:"text",value:"新聞 & 交通"}],
        navigation:[{label:"今日",href:"/live/periods?date=2026-10-11"}]};
    const calls=recording(t,()=>({data,coverage:{from:"2026-10-09",to:"2026-10-09"}}));
    const kept={q:"新聞 & 交通",tagid:"3,4",or:"1,2",not:"5",limit:"20"};
    const search={...kept,date:"2026-10-01",days:"7",offset:"20"};
    const html=renderToStaticMarkup(await ExpandedReport({...props("/live/days/2026-10-09"),search}));
    const form=html.match(/<form aria-label="切換每日直播日期".*?<\/form>/s)![0];
    assert.match(form,/action="\/live\/days" method="get".*上一日 2026-10-08.*type="date".*min="2022-11-19".*max="2026-10-11".*name="date" value="2026-10-09".*下一日 2026-10-10.*套用/s);
    assert.doesNotMatch(form,/name="(?:from|to|days|offset)"|2026-10-01/);
    const links=Array.from(form.matchAll(/href="([^"]+)"/g),m=>new URL(m[1].replaceAll("&amp;","&"),"https://example.org"));
    assert.deepEqual(links.map(link=>link.pathname),["/live/days","/live/days"]);
    assert.deepEqual(links.map(link=>Object.fromEntries(link.searchParams)),["2026-10-08","2026-10-10"].map(date=>({...kept,date})));
    for(const [key,value] of Object.entries(kept))assert.ok(form.includes('name="'+key+'" value="'+value.replace("&","&amp;")+'"'));
    assert.match(html,/回到今日.*當天可能沒有觀測.*name="from".*name="to".*name="days".*name="date" value="2026-10-09".*搜尋/s);
    assert.equal(calls.length,1);
});

test("live calendar labels disabled bounds and retains the before/after semantics of ranges",async t=>{
    const data={...report,rows:[{peak:100}],total:1,columns:[{key:"peak",label:"峰值"}],
        navigation:[{label:"今日",href:"/live/periods?date=2026-10-11"}]};
    recording(t,(_,q)=>({data,coverage:{from:q.get("from")??"2026-10-11",to:q.get("to")??"2026-10-11"}}));
    const today=await render("/live/days");
    assert.match(today,/disabled="" aria-label="下一日" aria-describedby="live-day-hint".*已到台北今日，無法前往下一日/s);
    assert.doesNotMatch(today,/2026-10-12|回到今日/);
    const earliest=renderToStaticMarkup(await ExpandedReport({...props("/live/days"),search:{from:"2022-11-19",to:"2022-11-22"}}));
    assert.match(earliest,/disabled="" aria-label="區間前一日".*區間後一日 2022-11-23.*已到最早可查日期/s);
    assert.doesNotMatch(earliest,/2022-11-18/);
});

test("live calendar explains a paged video ranking and offers independent day queries with the applied filters",async t=>{
    const {renderToReadableStream}=await import("react-dom/server");
    const from="2026-10-10",to="2026-10-11";
    const kept={q:"交通 & 新聞",tagid:"3,4",or:"1,2",not:"5",limit:"1"};
    const search={...kept,from,to,days:"7",date:"2026-10-01",offset:"1"};
    const calls=recording(t,(path,q)=>{
        if(path==="filter-options/tags")return {data:{kind:"tags",rows:[],missingIds:q.get("ids")?.split(","),hasMore:false},coverage:{}};
        const filters=Object.entries({...kept,from,to}).filter(([key])=>key!=="limit")
            .map(([key,value])=>({key,value,label:key==="q"?"影片／頻道":key,type:"text"}));
        return {data:{...report,filters,limit:1,offset:1,total:3,rows:[{peak:400,date:to}],
            columns:[{key:"date",label:"峰值日期"},{key:"peak",label:"實測峰值在線"}]},coverage:{from,to,sourceRows:12}};
    });
    const stream=await renderToReadableStream(await ExpandedReport({...props("/live/days/2026-10-01"),search}));
    await stream.allReady;
    const html=(await new Response(stream).text()).replaceAll("<!-- -->","");
    const controls=html.match(/<fieldset class="group\/live.*?依原條件單查.*?<\/div>/s)![0];
    assert.match(controls,/已套用.*日期區間.*2026-10-10.*2026-10-11.*2 日.*影片／頻道「交通 &amp; 新聞」.*分類全符合 #3、#4.*分類任一符合 #1、#2.*排除分類 #5.*上榜 3 部影片/s);
    assert.match(controls,/每部影片只列區間內最高的實測在線人數.*大於零.*分頁.*無法從本頁判定某日無結果或缺資料/s);
    assert.doesNotMatch(controls,/已觀測|未觀測|涵蓋|缺少 1 日|來源日誌 12 筆|name="offset"/);
    const radios=controls.match(/<input type="radio"[^>]+>/g)!;
    assert.equal(radios.length,3);
    assert.deepEqual(radios.filter(r=>r.includes("checked=")).map(r=>r.match(/value="(\w+)"/)![1]),["range"]);
    const forms=controls.match(/<form .*?<\/form>/gs)!;
    assert.equal(forms.length,4);
    for(const [i,form] of forms.entries()){
        assert.match(form,/action="\/live\/days" method="get"/);
        assert.doesNotMatch(form,/live-mode/);
        assert.deepEqual(Array.from(form.matchAll(/ name="(date|from|to|days)"/g),m=>m[1]),[["date"],["from","to"],["days"],["from","to"]][i]);
        for(const key of Object.keys(kept))assert.equal(form.split('name="'+key+'"').length,2);
    }
    const links=Array.from(controls.split("依原條件單查")[1].matchAll(/href="([^"]+)"/g),m=>new URL(m[1].replaceAll("&amp;","&"),"https://example.org"));
    assert.deepEqual(links.map(l=>[l.pathname,Object.fromEntries(l.searchParams)]),[from,to].map(date=>["/live/days",{...kept,date}]));
    assert.equal(calls.filter(url=>url.pathname.includes("/live/days")).length,1);
});

test("live calendar keeps explicit, relative and open-ended windows distinct when editing filters",async t=>{
    const today="2026-10-11";
    recording(t,(_,q)=>({data:{...report,total:1,rows:[{date:today,peak:5}],filters:[{key:"q",label:"搜尋",type:"text",value:""}]},
        coverage:{from:q.get("from")||today,to:today}}));
    for(const [path,search,mode,period] of [
        ["/live/days",{days:"1"},"recent",{days:"1"}],
        ["/live/days",{date:today,days:"7"},"day",{date:today}],
        ["/live/days/"+today,{days:"1"},"day",{date:today}],
        ["/live/days/"+today,{from:"2026-10-10",days:"1"},"range",{from:"2026-10-10"}],
        ["/live/days",{from:today,to:today},"range",{from:today,to:today}],
    ] as const){
        const html=renderToStaticMarkup(await ExpandedReport({...props(path),search}));
        const checked=html.match(/<input type="radio"[^>]*checked=""[^>]*>/g)!;
        assert.equal(checked.length,1);
        assert.ok(checked[0].includes('value="'+mode+'"'));
        const form=html.match(/<form .*?<\/form>/gs)!.find(f=>f.includes('name="q"')&&f.includes("套用"))!;
        assert.deepEqual(Object.fromEntries(Array.from(form.matchAll(/name="(date|from|to|days)" value="([^"]*)"/g),m=>[m[1],m[2]])),period);
    }
});

test("live calendar distinguishes zero qualifying logs from unavailable source counts on empty single days",async t=>{
    const date="2026-10-10";
    recording(t,(_,q)=>({data:report,coverage:{from:date,to:date,sourceRows:q.get("q")==="zero"?0:q.get("q")==="some"?2:null}}));
    for(const [q,note] of [["zero","符合條件的來源日誌 0 筆"],["some","符合條件的來源日誌 2 筆"],["unknown","來源日誌筆數未提供"]]){
        const html=renderToStaticMarkup(await ExpandedReport({...props("/live/days"),search:{date,q}}));
        assert.ok(html.includes(note+"。只有大於零的峰值會上榜，缺少取樣不代表在線人數為零。"));
        if(q!=="zero")assert.doesNotMatch(html,/來源日誌 0 筆/);
    }
});

test("daily trend year, group, metric and chart boundary submit together exactly once",async t=>{
    const path="/live/trends/daily";
    const search={group:"news",type:"total_views",from:"year",to:"2026-10-11",today:"1",limit:"20",offset:"20"};
    const items=(key:string,values:string[])=>values.map((value,i)=>({label:value,href:path+"?"+key+"="+value,active:i===0}));
    responses(t,{"live/trends/daily":{...report,tabRows:[
        {label:"觀測度量",items:items("type",["total_views","count_videos"])},
        {label:"比較群組",items:items("group",["news","party"])},
        {label:"期間",items:[{label:"一週",href:path+"?days=7&group=news&type=total_views&today=1"}]}],
        filters:[{key:"from",type:"text",value:"year"},{key:"to",type:"date",value:search.to},
            {key:"days",type:"number",value:"7"},{key:"today",label:"圖表納入結束日",type:"select",value:"1",
                options:[{label:"不納入",value:"0"},{label:"納入",value:"1"}]}]}},{from:"2026-01-01",to:search.to});
    const html=renderToStaticMarkup(await ExpandedReport({...props(path),search}));
    const form=html.match(/<form.*?<\/form>/s)![0];
    for(const key of ["from","to","today","group","type","limit"])assert.equal(form.split('name="'+key+'"').length,2);
    assert.match(form,/name="type".*value="total_views" selected="".*count_videos.*name="group".*value="news" selected="".*party.*name="today".*套用/s);
    assert.doesNotMatch(form,/name="(?:days|offset)"/);
    assert.match(html,/aria-label="期間快捷".*days=7&amp;group=news&amp;type=total_views&amp;today=1&amp;limit=20/s);
});

test("complete difference rankings show the raw value first in both tables without reordering",async t=>{
    const calls=recording(t,()=>dayResult(datesOf("2026-10-04",2),false,true,true));
    const html=renderToStaticMarkup(await ExpandedReport({...props("/tags/days"),search:{diff:"1"}}));
    assert.match(html,/名次仍按差值排列。.*diff=0.*差值 = 當日原值 −（該詞期間合計 ÷ 2 天）.*差值詞.*當日原值 1\.9.*差值 \+0\.95.*期間合計 1\.9.*觀測資料.*data-label="當日原值".*data-label="相對期間平均差"/s);
    assert.doesNotMatch(html,/缺日仍計入分母|正負反轉/);
    assert.equal(calls.length,1);
});

test("daily cells preserve the sign, zero and precision returned by the ranking API",async t=>{
    const dates=datesOf("2026-10-08",4);
    const cells=Object.fromEntries(dates.map((date,i)=>[date,{value:"詞"+i,
        detail:"差值 "+["0","-0.125","0.001","1,000.25"][i]+" · 當日 1 · 期間合計 4"}]));
    const result=dayResult(dates,false,true,true);
    result.data.sections![0].rows=[{rank:1,...cells}];
    recording(t,()=>result);
    const html=renderToStaticMarkup(await ExpandedReport({...props("/tags/days"),search:{diff:"1"}}));
    const matrix=html.match(/<table.*?<\/table>/s)![0];
    assert.match(matrix,/差值 0<.*差值 -0\.125<.*差值 \+0\.001<.*差值 \+1,000\.25</s);
});

test('applied conditions read as one list, whether the search form is open or closed',async()=>{
    const collection={rows:[],total:3,offset:0,limit:50} as never;
    const render=(search:Record<string,string>)=>renderSettled(createElement(ReportFilters,{path:'/videos',search,mode:'videos',collection}));
    const closed=await render({q:'交通',from:'2026-10-01',min:'1000'});
    assert.match(closed,/已套用<\/span><span[^>]*>搜尋「交通」 · 依發布時間由新到舊 · 2026-10-01 至 不限迄日（台北時間） · 觀看至少 1,000<\/span>/);
    assert.equal(closed.match(/已套用/g)?.length,1);
    assert.match(await render({q:'交通',or:'1',column:'viewCount'}),/已套用<\/span> 搜尋「交通」 · 依觀看數排序 · 任一分類 1 項<\/span>/);
    // Without a search word, another condition folds the form in the same way; a bare list keeps it open.
    assert.match(await render({min:'1000',column:'viewCount'}),/<details class="group\/applied.*已套用<\/span><span[^>]*>依觀看數排序 · 觀看至少 1,000<\/span>.*修改條件/s);
    assert.doesNotMatch(await render({}),/group\/applied/);
    // A channel's own list names its channel in the title: only what the reader added folds the form.
    const own=(search:Record<string,string>)=>renderSettled(createElement(ReportFilters,{path:'/channels/3/videos',search,mode:'videos',collection}));
    assert.match(await own({min:'5'}),/group\/applied/);assert.doesNotMatch(await own({}),/group\/applied/);
    // A chosen channel is named only in its picker, so that form stays open.
    assert.doesNotMatch(await render({channelId:'3',min:'5'}),/group\/applied/);
    assert.match(await render({or:'1,2',not:'5',limit:'200'}),/已套用<\/span> 依發布時間由新到舊 · 任一分類 2 項 · 排除分類 1 項 · 顯示 200 筆<\/span>/);
});

test('a relative live period states the dates it resolved to before how it was chosen',async t=>{
    const field=(key:string,value:string)=>({key,label:key,value,type:key==='days'?'number':'date'});
    const live={...report,filters:[field('from',''),field('to',''),field('days','7')]};
    responses(t,{'live/channels':live},{from:'2026-10-04',to:'2026-10-11'});
    assert.match(await settledRender('/live/channels'),/已套用<\/span><span[^>]*><span class="whitespace-nowrap">2026-10-04<\/span> 至 <span class="whitespace-nowrap">2026-10-11<\/span>（共 8 日） · 迄日為最近來源日<\/span>/);
    // An explicit range is not repeated.
    responses(t,{'live/channels':{...live,filters:[field('from','2026-10-04'),field('to','2026-10-11')]}},{from:'2026-10-04',to:'2026-10-11'});
    assert.equal((await settledRender('/live/channels')).match(/已套用.*?<\/summary>/s)![0].match(/2026-10-04/g)?.length,1);
});

test('a report without a value says where its records are, or that none exist, instead of offering guesses',async t=>{
    const empty=(storedDates?:{from:string|null;to:string|null})=>({...report,storedDates,total:2,filters:[],columns:[{key:'date',label:'日期'},{key:'total',label:'數值',kind:'number' as const}],
        rows:[{date:'2026-10-09',observedDays:0},{date:'2026-10-10',observedDays:0}],
        series:[{name:'甲',unit:'次',points:['2026-10-09','2026-10-10'].map(time=>({time,value:null}))}]});
    const page=async(path:string,data:ReturnType<typeof empty>)=>{responses(t,{[path.slice(1)]:data},{from:'2026-10-09',to:'2026-10-10'});return settledRender(path);};
    for(const path of ['/tags/1/trends','/tags/compare','/live/trends/daily','/mayor']){
        const found=await page(path,empty({from:'2026-01-05',to:'2026-09-20'}));
        assert.match(found,/的已存紀錄從 2026-01-05 到 2026-09-20/,path);
        assert.equal(/today=1/.test(found.match(/<a[^>]*><span>改看最近/)![0]),path==='/live/trends/daily',path);
        assert.match(found,/from=2026-09-19&amp;to=2026-09-20[^>]*><span>改看最近有紀錄的期間<\/span><span>2026-09-19 至 2026-09-20/,path);
        assert.doesNotMatch(found,/試查/,path);
        const none=await page(path,empty({from:null,to:null}));
        assert.match(none,/目前的條件下沒有已存的「[^」]+」紀錄，改查其他日期也不會有這項數值/,path);assert.doesNotMatch(none,/試查|改看最近有紀錄的期間|尚未核對其他期間|尚未查詢其他期間/,path);
        // A last record inside the empty period cannot be linked, so the other periods stay on offer.
        const inside=await page(path,empty({from:'2026-01-05',to:'2026-10-09'}));
        assert.match(inside,/最後一筆就在所選期間內/,path);assert.doesNotMatch(inside,/改看最近有紀錄的期間/,path);
        if(path!=='/tags/1/trends')assert.match(inside,/試查|重新查詢/,path);
        // An unknown answer keeps the earlier wording.
        assert.doesNotMatch(await page(path,empty()),/已存紀錄/,path);
    }
    // Without records in the chosen categories, a verified value in all of them is not contradicted.
    const points=['2026-10-09','2026-10-10'].map(time=>({time,value:null as number|null}));
    t.mock.method(globalThis,'fetch',async(url:string)=>{
        const query=new URL(url).searchParams,wide=!query.get('tagid');
        return Response.json({data:{...empty({from:null,to:null}),series:[{name:'甲',unit:'觀看引用',points:points.map(p=>({...p,value:wide?5:null}))}]},meta:{schemaVersion:1,timezone:'Asia/Taipei',coverage:{from:'2026-10-09',to:'2026-10-10'},warnings:[],requestedAt:'2026-10-11T05:00:00Z'}});});
    const scoped=await renderSettled(await ExpandedReport({...props('/tags/compare'),search:{tagid:'9',from:'2026-10-09',to:'2026-10-10'}}));
    assert.match(scoped,/目前的條件下沒有已存的「觀看引用」紀錄.*不限分類/s);
});

test('an hourly report keeps each day beside its source status, and an unrecorded person page keeps its other dates',async t=>{
    const section={key:'daily',title:'每日可用小時加總與來源',columns:[{key:'date',label:'日期'},{key:'views',label:'峰值'},{key:'source',label:'資料來源'}],rows:[{date:'2026-10-09',views:null,source:'尚無快取'}]};
    responses(t,{'live/hours':{...report,sections:[section]}});
    assert.match(await settledRender('/live/hours'),/日期<\/th>.*資料來源<\/th>.*峰值<\/th>/s);
    const path='/mayor/cities/taipei/people/'+encodeURIComponent('甲');
    const person={...report,total:1,rows:[{kind:'分類日觀測',views:null,videos:null,importance:null,change:null}],metrics:[{label:'本頁來源影片',value:0},{label:'已觀測單日量',value:null}],
        filters:[{key:'date',label:'日期',type:'date',value:'2026-10-10'},{key:'type',label:'觀測度量',type:'select',value:'tags_views',options:[{value:'tags_views',label:'觀看引用'}]}],navigation:[{label:'前一日',href:path+'/days/2026-10-09'}]};
    responses(t,{[path.slice(1)]:{...person,storedDates:{from:null,to:null}}});
    const html=await settledRender(path);
    // One metric without records says nothing about source videos on other dates: every way there stays.
    assert.match(html,/個分類都缺少觀測值.*四個分類目前都沒有已存的「觀看引用」紀錄，其他日期仍可能有來源影片.*其他日期（未確認有資料）/s);
    assert.match(html,/days\/2026-10-09/);assert.doesNotMatch(html,/縣市觀測/);assert.doesNotMatch(html,/改查其他日期也不會有/);
});

test("live periods keeps the observation date in the heading and extra filters in the disclosure",async t=>{
    const date="2026-10-11";
    const query={key:"q",type:"text",value:"",label:"影片／頻道"};
    const filters=[...["from","to","date"].map(key=>({key,type:"date",value:key==="date"?date:"",label:key})),query];
    const period={...report,description:"觀測日期 "+date,filters,navigation:[{label:"今日",href:"/live/periods?date="+date}]};
    responses(t,{"live/periods":period},{from:date,to:date});
    const html=await render("/live/periods");
    assert.match(html,/觀測日期 2026-10-11.*今日.*修改條件.*name="date".*name="q"/s);
    assert.doesNotMatch(html,/已套用|<summary[^>]*>[^<]*2026-10-11/);
    query.value="交通";
    assert.match(await render("/live/periods"),/影片／頻道 交通.*修改條件/s);
});

test("a shared keyword trend still offers analysis with no charted samples",async t=>{
    const analysis={kind:'video',group:'position',from:'2026-10-01',to:'2026-10-11',revision:0,sources:[],unknownTerm:false};
    responses(t,{"keywords/word/groups/trends":{...report,analysis}});
    assert.match(await render("/keywords/word/groups/trends"),/正在確認共用分析進度/);
});

test("live periods preserves the applied range and its day count",async t=>{
    const from='2026-10-09',to='2026-10-11';
    const filters=Object.entries({from,to,date:''}).map(([key,value])=>({key,label:key,type:'date',value}));
    responses(t,{'live/periods':{...report,filters}},{from,to});
    const summary=(await render('/live/periods')).match(/<summary[^>]*>.*?修改條件.*?<\/summary>/s)?.[0]??'';
    assert.match(summary,/已套用.*2026-10-09.*2026-10-11.*共 3 日/s);
});

test('all comparable reports default to one shared plot and keep missing groups and incompatible axes separate',async t=>{
    const points=Array.from({length:11},(_,i)=>({time:'2026-12-'+(i+10),value:i}));
    const lines=['泛藍','泛白','泛綠','泛紅'].map(name=>({name,unit:'人次',points}));
    const keyword=lines.map(s=>({...s,name:s.name+'／跨年'}));
    const paths=['keywords/word/groups/trends','keywords/word/live/trends','groups/position/trends','groups/word/live','live/groups/position/hours','live/trends/daily','tags/compare'];
    responses(t,{
        ...Object.fromEntries(paths.map(path=>[path,{...report,series:path.startsWith('keywords/')||path.endsWith('/live')?keyword:lines}])),
        'groups/mixed/trends':{...report,series:[...lines,{name:'缺日群組',unit:'人次',points:[{time:'2026-12-10',value:null}]}]},
        'live/videos/fixture/trend':{...report,series:[lines[0],{...lines[1],points:points.map(p=>({...p,time:p.time+'T00:00:00Z'}))}]},
    });
    for(const path of paths){
        const html=await render('/'+path);
        assert.equal(html.match(/role="img"/g)?.length,1,path);
        assert.doesNotMatch(html,/>分圖</,path);
        assert.match(html,/>數值<.*>比例<.*最近 7 點.*泛藍、泛白、泛綠、泛紅/s,path);
    }
    assert.match(await render('/groups/mixed/trends'),/泛藍、泛白、泛綠、泛紅.*另有 1 組.*缺日群組/s);
    const video=await render('/live/videos/fixture/trend');
    assert.equal(video.match(/role="img"/g)?.length,2);
    assert.doesNotMatch(video,/圖表顯示方式/);
});

test('trend reports show the same controls and use actual inclusive dates with dynamic window copy',async t=>{
    const points=Array.from({length:7},(_,i)=>({time:new Date(Date.UTC(2026,11,26+i)).toISOString().slice(0,10),value:i}));
    const lines=['泛藍','泛白','泛綠','泛紅'].map(name=>({name:name+'／跨年',unit:'人次',points}));
    const paths=['keywords/word/groups/trends','keywords/word/live/trends','groups/position/trends','groups/word/live','live/trends/daily','tags/compare','tags/trends','channels/1/trends'];
    const trend={window:14,aggregation:'avg'};
    responses(t,Object.fromEntries(paths.map(path=>[path,{...report,trend,series:lines}])));
    for(const path of paths){
        const html=renderToStaticMarkup(await ExpandedReport({...props('/'+path),search:{window:'14',aggregation:'avg',offset:'50',analysis:'stale',type:'tags_views'}}));
        const form=html.match(/<form[^>]*aria-label="趨勢設定"[^>]*>.*?<\/form>/s)?.[0]??'';
        assert.match(form,/查詢期間.*7 天.*14 天.*30 天.*90 天.*自訂日期/s,path);
        assert.match(form,/移動窗口.*1 天（原始值）.*3 天.*7 天.*14 天.*30 天/s,path);
        assert.match(form,/計算方式.*移動加總.*移動平均/s,path);
        assert.match(form,/name="type" value="tags_views"/,path);
        assert.doesNotMatch(form,/name="(?:analysis|offset)"/,path);
        assert.match(form,/2026-12-26 至 2027-01-01/,path);
        if(path==='groups/position/trends')assert.match(form,/name="from" value="2026-12-25"/);
        if(path==='live/trends/daily')assert.match(form,/name="today" value="1"/);
        assert.doesNotMatch(html,/選擇比較項目|每點回看含當日|按有值日數平均/,path);
        assert.doesNotMatch(html,/每點回看 7 天|前 6 天的每日峰值/,path);
    }
});

test('initial trend reads request the same calculation as reapplying the displayed defaults',async t=>{
    const seen:URL[]=[];
    t.mock.method(globalThis,'fetch',async(url:string)=>{
        seen.push(new URL(url));
        return Response.json({data:report,meta:{schemaVersion:1,timezone:'Asia/Taipei',coverage:{},warnings:[]}});
    });
    for(const [path,aggregation] of [['/tags/trends','sum'],['/tags/3/trends','sum'],['/live/trends/daily','avg'],['/channels/3/trends','avg']]){
        const search=path.startsWith('/tags/')?{type:'average'}:{};
        for(const query of [search,{...search,window:'7',aggregation},{...search,window:'3',aggregation:'avg'}]){
            await ExpandedReport({...props(path),search:query});
        }
        const urls=seen.filter(u=>u.pathname.endsWith('/api/v1'+path));
        assert.equal(urls.length,3);
        assert.equal(urls[0].search,urls[1].search);
        assert.equal(urls[0].searchParams.get('aggregation'),aggregation);
        assert.equal(urls[2].searchParams.get('window'),'3');
        assert.equal(urls[2].searchParams.get('aggregation'),'avg');
    }
});
