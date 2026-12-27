import {strict as assert} from "node:assert";
import {test,type TestContext} from "node:test";
import {createRequire,registerHooks} from "node:module";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import type {AiDaysData} from "./api";
import type {PromptMedia} from "./ai-day-prompt-preview";
import type {PromptSourceCheck,PromptSourceChecks} from "../../../api/src/contracts";
import {channelCheck,comparePrompt,failedStep,omissionReason,publishedSources} from "./ai-day-prompt-comparison";

const hook=registerHooks({
    resolve(specifier,context,next){
        return next(specifier,specifier==="server-only"?{...context,conditions:[...context.conditions,"react-server"]}:context);
    },
});
const {PromptComparisonView,PromptDailyComparison,PublishedSources}:typeof import("../components/ai/PromptDailyComparison")=createRequire(import.meta.url)("../components/ai/PromptDailyComparison");
hook.deregister();

type Evidence=AiDaysData["rows"][number]["evidence"][number];
const ids=(n:number)=>Array.from({length:n},(_,i)=>`Synthetic0${i}`);
const cite=(channelId:number,videos:number,extra:Partial<Evidence>={}):Evidence=>({
    channelId,channelTitle:`合成頻道${channelId}`,event:"合成事件",videoIds:ids(videos),keywords:[],people:[],
    source:{table:"urt_channel_ai",id:100+channelId},...extra,
});
const topic=(evidence:Evidence[],id="1:0"):AiDaysData["rows"][number]=>({
    id,dailyId:1,title:"合成議題"+id,channelCount:evidence.length,videoCount:evidence.reduce((n,e)=>n+e.videoIds.length+(e.withheldVideoReferenceCount??0),0),score:0,keywords:[],people:[],evidence,unresolvedReferences:[],
});
const daily=(rows:AiDaysData["rows"],stats:[number,number,number],extra:Partial<AiDaysData>={}):AiDaysData=>({
    date:"2026-10-11",dateFrom:null,dateTo:null,dailyId:1,condition:"all",rows,channels:stats[0],source:"daily-cache",updatedAt:null,rawVideoRows:4,
    sourceChannels:stats[0],sourceStats:{channels:stats[0],channelsWithEvents:stats[1],eventRows:stats[1],videoRefs:stats[2]},...extra,
});
const included=(channelId:number,sourcePk=String(100+channelId)):PromptMedia=>({
    channelId,sourcePk,title:`合成頻道${channelId}`,videoCount:3,events:[{event:"合成事件",description:"",videoCount:3,keywords:[]}],
});
const none={condition:"all",sourceCount:0,media:[],omittedMedia:[]};
const props={...none,date:"2026-10-11",typeName:"單日",conditionLabel:"全部"};
const reported=daily([topic([cite(1,2),cite(2,1)])],[2,1,2]);
const view=(patch:Partial<Parameters<typeof PromptComparisonView>[0]>={})=>
    renderToStaticMarkup(createElement(PromptComparisonView,{...props,daily:reported,...patch}));

const rejected=(channelId:number,failed:PromptSourceCheck["failed"],passed:PromptSourceCheck["passed"],extra:Partial<PromptSourceCheck>={}):PromptSourceCheck=>({
    channelId,title:`合成頻道${channelId}`,included:false,passed,failed,conditionTags:null,events:null,
    records:{period:1,dataType:1,producer:0,active:0,dataTypes:["oneday"]},...extra,
});
const checked=(channels:PromptSourceCheck[],extra:Partial<PromptSourceChecks>={}):PromptSourceChecks=>({
    status:"complete",truncated:false,required:{dataType:"oneday",producer:"CLI",condition:"all",sourceLimit:1000,minimumVideos:2},channels,...extra,
});
const words=(html:string)=>html.replace(/<[^>]+>/g,"");
const published=(daily:AiDaysData)=>renderToStaticMarkup(createElement(PublishedSources,{daily,date:"2026-10-11"}));

test("the reported day: two stored channels, one over the threshold, none selected by the preview",()=>{
    const {channels,uncited}=comparePrompt(reported,none);
    assert.equal(uncited,0);
    assert.deepEqual(channels.map(c=>[c.channelId,c.daily?.references,c.daily?.qualified,c.prompt.state]),
        [[1,2,true,"unselected"],[2,1,false,"unselected"]]);
    // The local fixture: neither summary was produced by the system, so both stop at the same condition.
    const html=view({sourceChecks:checked([rejected(1,"producer",["period","data_type"]),rejected(2,"producer",["period","data_type"])])});
    assert.match(words(html.split("<table")[0]!),/^模擬與已發布議題的逐頻道對照0 個頻道符合模擬的來源條件，納入 0 個。已發布的議題不受影響。2 支影片的門檻只用於統計和提示詞選材，同日議題仍可引用未達門檻的事件。$/);
    const cells=[...html.matchAll(/data-label="本次模擬">(.*?)<\/td>/g)].map(m=>words(m[1]!));
    const plain="未納入 · 摘要來源不是本站自動產生（1 筆單日摘要都不是）";
    const reason=plain+"查證條件與原始代碼條件：產生者（producer，欄位 user_token）要求：系統（CLI）產生實際：1 筆單日摘要都不是系統產生已通過：摘要日期、摘要類型。後續條件未檢查。";
    assert.deepEqual(cells,[reason,reason]);
    // Codes and field names appear only behind a disclosure.
    let visible=html;
    for(let before="";before!==visible;)visible=(before=visible,visible.replace(/<details[^>]*>(?:(?!<details)[\s\S])*?<\/details>/g,""));
    assert.match(words(visible),/摘要來源不是本站自動產生/);
    assert.doesNotMatch(words(visible),/CLI|user_token|producer|卡在|產生者/);
    assert.match(html,/合成頻道1.*2 次影片引用，達 2 支門檻.*摘要 #101.*合成頻道2.*未達 2 支門檻/s);
    assert.doesNotMatch(html,/來源選取時未列入|未提供.*個別原因|無法判定/);
    // Every earlier count stays, one step further in.
    const used=words(published(reported));
    assert.match(used,/^已發布議題採用的來源本議題採用 2 個頻道、2 支影片。合成頻道1 當日分析.*2 次影片引用 · 摘要 #101合成頻道2 當日分析.*1 次影片引用 · 摘要 #102.*回每日議題核對來源影片/s);
    assert.match(used,/已讀 2 個頻道.*達門檻事件1 個頻道、1 則事件，共 2 次影片引用.*議題實際引用1 個議題，共 3 次影片引用.*收錄影片名單內頻道當日共 4 支/s);
    // Nothing from the simulation is mixed into what was published.
    assert.doesNotMatch(used,/模擬|預覽|未納入/);
    assert.match(html,/href="\/channels\/1\/ai\/days\?date=2026-10-11"/);
});

test("a reason that cannot be determined names the missing field and never a condition",()=>{
    const cells=(sourceChecks?:PromptSourceChecks,sourceCount=0)=>words(view({sourceChecks,sourceCount}).match(/data-label="本次模擬">(.*?)<\/td>/)![1]!);
    assert.equal(cells(),"未納入，原因無法判定這次沒有取得各頻道的檢查結果。查證條件與原始代碼API 回應沒有 sourceChecks 欄位");
    assert.match(cells(undefined,5),/沒有取得各頻道的檢查結果。也可能超出頻道上限。.*沒有 sourceChecks 欄位/);
    assert.match(cells(checked([],{status:"unavailable"})),/原因無法判定.*sourceChecks\.status 為 unavailable/);
    assert.match(cells(checked([],{truncated:true})),/原因無法判定.*sourceChecks\.truncated/);
    assert.match(cells(checked([rejected(1,null,["period"])])),/原因無法判定.*資料有變動/);
    // Only a complete list can establish that the day has no summary.
    assert.equal(cells(checked([])),"未納入 · 沒有起訖正好是這一天的摘要查證條件與原始代碼條件：摘要日期（period，欄位 date_from、date_to）要求：起訖正好是這一天的摘要實際：0 筆這是第一個條件。後續條件未檢查。");
});

test("each failed condition states its required and stored value",()=>{
    const events={total:3,named:3,unique:2,described:2,validVideoIds:2,qualified:0,maxVideos:1};
    const state=(check:PromptSourceCheck,required:Partial<PromptSourceChecks["required"]>={},label="全部")=>{
        const checks=checked([check]),step=failedStep(check,{...checks,required:{...checks.required,...required}},1200,label)!;
        return [step.name,step.required,step.actual];
    };
    assert.deepEqual(state(rejected(1,"data_type",["period"],{records:{period:2,dataType:0,producer:0,active:0,dataTypes:["todate","week"]}})),["摘要類型","單日摘要","只有累計、每週摘要"]);
    assert.deepEqual(state(rejected(1,"active",[],{records:{period:2,dataType:2,producer:2,active:0,dataTypes:["oneday"]}})),["刪除狀態","未刪除的摘要","2 筆都已刪除"]);
    assert.deepEqual(state(rejected(1,"condition",[],{conditionTags:[3,13]}),{condition:"green"},"泛綠"),["頻道分類","屬於「泛綠」分類","屬於泛藍"]);
    assert.deepEqual(state(rejected(1,"condition",[],{conditionTags:[13]}),{condition:"green"},"泛綠")[2],"沒有「泛綠」分類");
    assert.deepEqual(state(rejected(1,"condition",[]),{condition:"neutral"},"較無偏"),["頻道分類","沒有泛藍、泛綠、財經或世界等分類","沒有分類資料"]);
    assert.deepEqual(state(rejected(1,"source_limit",[])),["頻道上限","排在最新 1,000 個頻道內","共 1,200 個頻道符合，此頻道排在後面"]);
    assert.deepEqual(state(rejected(1,"event_description",[],{events})),["事件描述","事件附描述","2 則都沒有描述"]);
    assert.deepEqual(state(rejected(1,"event_videos",[],{events})),["影片引用數","單則至少引用 2 支影片","單則最多 1 支"]);
    assert.equal(failedStep(rejected(1,null,[]),checked([]),0,"全部"),null);
    // A code from a newer API is shown as it is.
    assert.deepEqual(state(rejected(1,"later_step" as never,[])),["later_step","未說明","未說明"]);
    const reason=(check:PromptSourceCheck,required={},label="全部")=>{const checks=checked([check]);return failedStep(check,{...checks,required:{...checks.required,...required}},1200,label)!.reason;};
    assert.equal(reason(rejected(1,"event_videos",[],{events})),"單則事件最多引用 1 支影片，未達 2 支");
    assert.equal(reason(rejected(1,"condition",[],{conditionTags:[3]}),{condition:"green"},"泛綠"),"頻道分類不符「泛綠」條件，屬於泛藍");
    assert.equal(reason(rejected(1,"later_step" as never,[])),"沒有通過新增的來源條件「later_step」");
    assert.deepEqual(channelCheck(9,checked([])),{channelId:9,title:null,included:false,passed:[],failed:"period",records:{period:0,dataType:0,producer:0,active:0,dataTypes:[]},conditionTags:null,events:null});
});

test("the threshold stays unknown while an uncited event could be the one that passes",()=>{
    // Both channels have one single-video citation, yet the day counts one qualified channel.
    const {channels}=comparePrompt(daily([topic([cite(1,1),cite(2,1)])],[2,1,2]),none);
    assert.deepEqual(channels.map(c=>c.daily?.qualified),[null,null]);
    assert.match(view({daily:daily([topic([cite(1,1)])],[1,1,2])}),/引用的事件未達 2 支門檻但議題仍引用/);
    // Withheld and invalid references count exactly as in the daily statistics.
    const partial=comparePrompt(daily([topic([cite(1,0,{withheldVideoReferenceCount:2}),cite(2,1,{invalidReferenceCount:1})])],[2,2,4]),none);
    assert.deepEqual(partial.channels.map(c=>c.daily?.qualified),[true,true]);
});

test("known planner reasons, record identity and shared channels are matched by ID with differences first",()=>{
    const omittedMedia=[{channelId:2,title:"新名稱",sourcePk:"900",reason:"no_qualifying_events"},{channelId:3,title:null,sourcePk:"103",reason:"missing_title"}];
    const selection={...none,sourceCount:3,media:[included(1)],omittedMedia};
    // One event cited by two topics counts once.
    const data=daily([topic([cite(1,2),cite(2,1)]),topic([cite(1,2)],"1:1")],[2,1,2]);
    const {channels}=comparePrompt(data,selection);
    assert.deepEqual(channels.map(c=>[c.channelId,c.title,c.prompt.state]),[[2,"新名稱","omitted"],[3,"頻道 3","omitted"],[1,"合成頻道1","included"]]);
    assert.deepEqual([channels[2]!.daily?.events,channels[2]!.daily?.references],[1,2]);
    const html=view({...selection,daily:data});
    assert.match(html,/合成頻道1.*1 則事件、2 次影片引用.*逐頻道對照時.*只計一次/s);
    assert.match(words(published(data)),/2 個議題共採用.*合成頻道1.*2 次影片引用.*合成頻道2.*議題實際引用2 個議題.*共 5 次影片引用/s);
    assert.deepEqual(publishedSources(data).map(c=>[c.channelId,c.references,c.events.length]),[[1,2,1],[2,1,1]]);
    assert.match(html,/新名稱.*沒有事件同時符合格式與影片引用門檻.*未記錄是哪一項不符.*摘要 #900，與同日議題不同筆/s);
    assert.match(html,/頻道 3.*不在已讀頻道中.*頻道沒有名稱/s);
    assert.match(html,/合成頻道1.*已納入.*摘要 #101，同一筆/s);
    // With the checks, the read channel names its exact event condition and the included one its passed total.
    const events={total:1,named:1,unique:1,described:1,validVideoIds:1,qualified:0,maxVideos:1};
    const precise=words(view({...selection,daily:data,sourceChecks:checked([rejected(2,"event_videos",["period","event_video_ids"],{events}),{...rejected(1,null,["period","data_type"]),included:true}])}));
    assert.match(precise,/新名稱.*單則事件最多引用 1 支影片，未達 2 支.*影片引用數（event_videos）.*單則最多 1 支已通過：摘要日期、影片編號格式。摘要 #900.*已納入 · 1 則事件、3 次影片引用已通過全部 2 項條件摘要 #101，同一筆/s);
    assert.doesNotMatch(precise,/未記錄是哪一項/);
    assert.equal(omissionReason("other"),"未納入，原因代碼 other。");
});

test("a source cap and unnamed channels are stated as unknown, never as a selection failure",()=>{
    const {channels}=comparePrompt(reported,{...none,sourceCount:5,media:[included(1)]});
    assert.equal(channels.find(c=>c.channelId===2)?.prompt.state,"unlisted");
    const partial={...daily([topic([cite(1,2),cite(2,1)])],[4,2,4]),
        rows:[{...topic([cite(1,2),cite(2,1)]),unresolvedReferences:[{channelTitle:"未知台",event:"甲"},{channelTitle:"未知台",event:"乙"}]}]};
    const html=view({sourceCount:5,media:[included(1),included(9)],daily:partial});
    assert.match(html,/原因無法判定.*也可能超出頻道上限/s);
    assert.doesNotMatch(html,/條件：/);
    assert.match(html,/合成頻道9.*未見議題引用，無法確認是否已讀/s);
    assert.match(html,/另有 2 個已讀頻道無法從議題引用辨識/s);
    assert.match(published(partial),/另有 1 個媒體名稱對應不到.*議題實際引用.*可追溯部分.*共 3 次影片引用/s);
});

test("conditions, regrouped sources and long lists keep their own scope",()=>{
    const many=Array.from({length:11},(_,i)=>cite(i+1,1));
    const html=view({condition:"blue",conditionLabel:"泛藍",daily:daily([topic(many)],[11,11,11],{condition:"blue",source:"channel-summaries"})});
    assert.match(html,/其餘 3 個頻道/);
    assert.match(html,/屬「泛藍」分類/);
    assert.match(html,/重新分組.*事件有標題即可.*引用至少 1 支影片/s);
    assert.doesNotMatch(html,/已存彙整|2 支門檻/);
    // Three short rules first; the full conditions open from their own disclosure.
    const rules=html.slice(html.indexOf("比較兩邊的選取條件")).split("<details>")[0]!;
    assert.equal(rules.match(/<li>/g)?.length,3);
    assert.match(view(),/已存彙整，頻道取自當時的名單/);
    const snapshot=view({daily:{...reported,lineage:{state:"immutable-snapshot",runId:"r"}}});
    assert.match(snapshot,/取自生成當時的快照/);
    // Its own input was already limited to events over the threshold.
    assert.match(published({...reported,lineage:{state:"immutable-snapshot",runId:"r"}}),/只採用引用至少 2 支影片的事件/);
    assert.doesNotMatch(snapshot,/仍可引用未達門檻|也可引用只列 1 支/);
    // The query's own field values open with the full conditions.
    assert.match(view({sourceChecks:checked([])}),/完整條件與計數方式.*data_type=oneday、user_token=CLI/s);
});

function respond(t:TestContext,response:()=>Response|Promise<Response>){
    return t.mock.method(globalThis,"fetch",async()=>response());
}
const body=(data:AiDaysData)=>Response.json({data,meta:{schemaVersion:1,timezone:"Asia/Taipei",coverage:{},warnings:[],requestedAt:"2026-10-11T05:00:00Z"}});
const load=async()=>renderToStaticMarkup(await PromptDailyComparison(props));

test("the comparison needs one read of the same day and condition and says when it has none",async t=>{
    const fetch=respond(t,()=>body(reported));
    assert.match(await load(),/已發布議題採用的來源.*<details class=.*依目前資料模擬提示詞.*不是議題生成時的輸入.*模擬與已發布議題的逐頻道對照/s);
    assert.equal(fetch.mock.callCount(),1);
    const url=new URL(String((fetch.mock.calls[0]!.arguments as unknown[])[0]));
    assert.deepEqual([url.pathname.split("/api/v1/")[1],url.searchParams.get("date"),url.searchParams.get("condition")],["ai/days","2026-10-11","all"]);
    fetch.mock.mockImplementation(async()=>body({...reported,date:"2026-10-10"}));
    assert.match(await load(),/目前讀不到，無法列出已採用的來源.*<details open=""/s);
    fetch.mock.mockImplementation(async()=>new Response(null,{status:503}));
    assert.match(await load(),/目前讀不到，無法列出已採用的來源.*<details open=""/s);
    fetch.mock.mockImplementation(async()=>body({...reported,source:"none",rows:[]}));
    assert.match(await load(),/沒有可讀的頻道摘要/);
});

test("the published topics may take longer than a side check, yet never hold the page without limit",async t=>{
    t.mock.timers.enable({apis:["setTimeout"]});
    let finish:(value:Response)=>void=()=>{};
    t.mock.method(globalThis,"fetch",()=>new Promise<Response>(resolve=>{finish=resolve;}));
    const slow=load();t.mock.timers.tick(5000);finish(body(reported));
    assert.match(await slow,/已發布議題採用的來源/);
    const stuck=load();t.mock.timers.tick(6000);
    assert.match(await stuck,/目前讀不到，無法列出已採用的來源/);
});
