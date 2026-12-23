import {test,type TestContext} from "node:test";
import assert from "node:assert/strict";
import {createRequire,registerHooks} from "node:module";
import {renderToStaticMarkup} from "react-dom/server";
import type {ReportData} from "./report-contract";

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
    assert.match(html,/逐日排名對照.*差值 = 當日原值 −（該詞期間合計 ÷ 8 天）.*有效資料 2 \/ 8 天，缺少的 6 天仍計入分母，不代表零。.*<table.*每日總量與缺漏/s);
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
    assert.match(channel,/甲台 · 頻道提示詞預覽.*已納入 2 支影片.*最低事件數（3 則）/s);
    const daily=renderToStaticMarkup(await AiDayPromptBoard(props("/ai/days/prompt")));
    assert.match(daily,/至少須引用 2 支影片.*沒有符合條件的媒體事件/s);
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
    assert.match(html,/完整影片名稱.*data-label="實測峰值在線"[^>]*>0<.*data-label="頻道分類".*無觀測值.*data-label="峰值日期".*2026\/10\/11.*href="\/live\/videos\/X\/trend"/s);
});

test("live vocabulary distinguishes requested days and usable source days from the ranking size",async t=>{
    const section={key:"daily-source-totals",title:"每日來源與覆蓋",columns:[{key:"state",label:"來源狀態"}],
        rows:[{state:"已觀測"},{state:"無來源"}]};
    responses(t,{"live/tags":{...report,sections:[section]}});
    const html=await render("/live/tags");
    assert.match(html,/沒有可排行的直播詞彙.*排行詞彙共 0 個。查詢 2 日，來源已觀測 1 日.*每日來源與覆蓋.*2 個查詢日.*無來源/s);
    assert.doesNotMatch(html,/2 筆/);
});

test("cloud and event history explain missing sections without suggesting date controls",async t=>{
    const empty=(title:string,key?:string)=>({...report,sections:[{title,key,columns:[],rows:[]}]});
    responses(t,{"channels/8/cloud":empty("短期原始權重","short"),"ai/events/8/history":empty("編輯已審核的事件關聯")});
    const cloud=await render("/channels/8/cloud"), history=await render("/ai/events/8/history");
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
    assert.match(await render("/tags/3/trends"),/查詢日期 2026-01-01 至 2026-01-03 · 含首尾共 3 日.*圖表 2026-01-01 至 2026-01-03 · 3 個時點/s);
    const live=renderToStaticMarkup(await ExpandedReport({...props("/live/trends/daily"),search:{from:"year",to,type:"count_videos"}}));
    assert.match(live,/<details class="group mb-4.*篩選條件.*年初至結束日 · <span class="whitespace-nowrap">2026-01-01<\/span> 至 <span class="whitespace-nowrap">2026-01-03.*直播影片數.*圖表不納入結束日.*<\/summary>.*name="type" value="count_videos".*name="from" value="year"/s);
    assert.match(live,/aria-label="期間快捷".*最近來源日.*href="\/live\/trends\/daily\?days=7&amp;type=count_videos".*一週/s);
    assert.doesNotMatch(live,/aria-label="期間"|name="days"/);
    assert.match(live,/含首尾共 3 日.*圖表 2026-01-01 至 2026-01-02 · 2 個時點.*圖表未納入結束日/s);
});

test("group periods exclude the boundary and separate the last rolling value from the end date",async t=>{
    const series=[{name:"甲",unit:"次",points:[{time:"2026-01-01",value:0},{time:"2026-01-02",value:null}]}];
    const ranking=(viewsKnownDays:number)=>({...report,total:1,rows:[{viewsKnownDays,videosKnownDays:0}]});
    responses(t,{"groups/a/trends":{...report,series},"groups/a/ranking":ranking(1),
        "groups/b/ranking":ranking(2),"groups/c/ranking":ranking(0)},
        {from:"2025-12-31",to:"2026-01-02",startBoundary:"exclusive",requestedDays:2});
    assert.match(await render("/groups/a/trends"),/<h1.*趨勢日期 2026-01-01 至 2026-01-02 · 共 2 日.*台北時間 · 有值的七日趨勢截至 2026-01-01.*<\/header>/s);
    assert.match(await render("/groups/a/ranking"),/排行期間 2026-01-01 至 2026-01-02.*台北時間 · 未提供最後有值日期/s);
    assert.match(await render("/groups/b/ranking"),/排行資料截至 2026-01-02/);
    assert.match(await render("/groups/c/ranking"),/期間內無有效排行數值/);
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
        const html=await render(path);
        assert.match(html,/所列 3 組.*甲、乙、丙.*展開查看各組與逐[日時]數值/s);
        assert.equal((html.match(/無觀測值/g)??[]).length,3);
        assert.doesNotMatch(html,/這個期間尚無有效觀測值|role="img"/);
    }
    const mixed=await render("/live/hours");
    assert.match(mixed,/role="img" aria-label="有效".*2 筆有效觀測.*另有 3 組.*逐時數值/s);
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
    assert.match(html,/2 日累計觀看紀錄.*連續 7 天.*查看累計實測觀看（2 日）.*七日移動估計數值表格/s);
    assert.doesNotMatch(html,/切換至|這個期間尚無有效觀測值/);
    assert.match(await render("/channels/11/trends"),/原始觀看差暫無可用數值.*相鄰兩天.*查看累計實測觀看/s);
    const paged=renderToStaticMarkup(await ExpandedReport({...props("/channels/9/trends"),search:{from:"2026-10-01",offset:"3"}}));
    assert.match(paged,/查看本頁累計實測觀看.*href="\/channels\/9\/trends\?from=2026-10-01&amp;offset=3&amp;mode=pred"/s);
    assert.doesNotMatch(await render("/channels/10/trends"),/暫無可用數值|查看累計實測觀看/);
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
        const html=await render(path);
        assert.match(html,/<details class="mt-6 min-w-0"><summary[^>]*>觀測明細.*?<\/summary>.*?<table.*?無觀測值.*?<\/table>.*?<\/details>/s,path);
        assert.doesNotMatch(html,/快取日數|<h2[^>]*>觀測資料/);
        if(path.includes("live/trends")||path.endsWith("/live")){
            assert.match(html,/共 30 個時點.*觀測明細.*本頁 30 筆.*每點回看 7 天，其中有資料 0 天.*交通.*2026\/10\/11/s);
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
        const html=await render(path);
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
    const duration=await render("/live/continuous"),tags=await render("/live/tags"),trend=await render("/tags/1/trends");
    assert.match(duration,/持續超過 8 小時.*<\/summary>.*持續超過幾小時（1–168）.*name="hours" value="8"/s);
    assert.match(tags,/<span class="whitespace-nowrap">2026-10-04<\/span> 至 <span class="whitespace-nowrap">2026-10-11<\/span> · 觀看 · 最多 100 筆.*<\/summary>.*顯示筆數（1–200）.*name="limit" value="100"/s);
    assert.match(trend,/含結束日共 8 天 · 結束日往前 1 天.*<\/summary>.*結束日往前幾天.*name="today" value="1"/s);
    assert.doesNotMatch(await render("/tags/2/trends"),/含結束日共 8 天|結束日往前 1 天/);
});
