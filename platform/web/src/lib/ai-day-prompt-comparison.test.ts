import {strict as assert} from "node:assert";
import {test,type TestContext} from "node:test";
import {createRequire,registerHooks} from "node:module";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import type {AiDaysData} from "./api";
import type {PromptMedia} from "./ai-day-prompt-preview";
import {comparePrompt,omissionReason} from "./ai-day-prompt-comparison";

const hook=registerHooks({
    resolve(specifier,context,next){
        return next(specifier,specifier==="server-only"?{...context,conditions:[...context.conditions,"react-server"]}:context);
    },
});
const {PromptComparisonView,PromptDailyComparison}:typeof import("../components/ai/PromptDailyComparison")=createRequire(import.meta.url)("../components/ai/PromptDailyComparison");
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

test("the reported day: two stored channels, one over the threshold, none selected by the preview",()=>{
    const {channels,uncited}=comparePrompt(reported,none);
    assert.equal(uncited,0);
    assert.deepEqual(channels.map(c=>[c.channelId,c.daily?.references,c.daily?.qualified,c.prompt.state]),
        [[1,2,true,"unselected"],[2,1,false,"unselected"]]);
    const html=view();
    assert.match(html.split('<table')[0]!.replace(/<[^>]+>/g,''),/已讀 2 個頻道.*達門檻事件1 個頻道、1 則事件，共 2 次影片引用.*議題實際引用1 個議題，共 3 次影片引用.*提示詞預覽0 個符合來源條件，納入 0 個頻道/s);
    assert.match(html,/合成頻道1.*2 次影片引用，達 2 支門檻.*摘要 #101.*來源選取時未列入.*合成頻道2.*未達 2 支門檻/s);
    assert.equal(html.match(/預覽未提供「來源選取時未列入」的個別原因/g)?.length,1);
    assert.doesNotMatch(html,/尚未檢查|缺少名稱|事件檢查未通過|未通過來源選取/);
    assert.match(html,/href="\/channels\/1\/ai\/days\?date=2026-10-11"/);
    assert.doesNotMatch(html,/未記錄是哪一項/);
});

test("the threshold stays unknown while an uncited event could be the one that passes",()=>{
    // Both channels have one single-video citation, yet the day counts one qualified channel.
    const {channels}=comparePrompt(daily([topic([cite(1,1),cite(2,1)])],[2,1,2]),none);
    assert.deepEqual(channels.map(c=>c.daily?.qualified),[null,null]);
    assert.match(view({daily:daily([topic([cite(1,1)])],[1,1,2])}),/引用的事件未達 2 支門檻/);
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
    assert.match(html,/議題實際引用.*2 個議題.*共 5 次影片引用.*合成頻道1.*1 則事件、2 次影片引用.*逐頻道對照時.*只計一次/s);
    assert.match(html,/新名稱.*事件檢查未通過.*未記錄是哪一項不符.*摘要 #900，與同日議題不同筆/s);
    assert.match(html,/頻道 3.*不在已讀頻道中.*頻道沒有名稱/s);
    assert.match(html,/合成頻道1.*已納入.*摘要 #101，同一筆/s);
    assert.doesNotMatch(html,/來源選取時未列入/);
    assert.equal(omissionReason("other"),"未納入，原因代碼 other。");
});

test("a source cap and unnamed channels are stated as unknown, never as a selection failure",()=>{
    const {channels}=comparePrompt(reported,{...none,sourceCount:5,media:[included(1)]});
    assert.equal(channels.find(c=>c.channelId===2)?.prompt.state,"unlisted");
    const html=view({sourceCount:5,media:[included(1),included(9)],daily:{...daily([topic([cite(1,2),cite(2,1)])],[4,2,4]),
        rows:[{...topic([cite(1,2),cite(2,1)]),unresolvedReferences:[{channelTitle:"未知台",event:"甲"},{channelTitle:"未知台",event:"乙"}]}]}});
    assert.match(html,/無法確認個別頻道是否超出上限.*未列出，原因不詳/s);
    assert.doesNotMatch(html,/來源選取時未列入|未通過來源選取/);
    assert.match(html,/合成頻道9.*未見議題引用，無法確認是否已讀/s);
    assert.match(html,/另有 2 個已讀頻道無法從議題引用辨識.*另有 1 個媒體名稱對應不到/s);
    assert.match(html,/議題實際引用.*可追溯部分.*共 3 次影片引用/s);
});

test("conditions, regrouped sources and long lists keep their own scope",()=>{
    const many=Array.from({length:11},(_,i)=>cite(i+1,1));
    const html=view({condition:"blue",conditionLabel:"泛藍",daily:daily([topic(many)],[11,11,11],{condition:"blue",source:"channel-summaries"})});
    assert.match(html,/其餘 3 個頻道/);
    assert.match(html,/屬「泛藍」分類/);
    assert.match(html,/重新分組.*事件有標題即可.*引用至少 1 支影片/s);
    assert.doesNotMatch(html,/已存彙整|2 支門檻/);
    assert.match(view(),/已存彙整，頻道取自當時的名單/);
    assert.match(view({daily:{...reported,lineage:{state:"immutable-snapshot",runId:"r"}}}),/取自生成當時的快照/);
});

function respond(t:TestContext,response:()=>Response|Promise<Response>){
    return t.mock.method(globalThis,"fetch",async()=>response());
}
const body=(data:AiDaysData)=>Response.json({data,meta:{schemaVersion:1,timezone:"Asia/Taipei",coverage:{},warnings:[],requestedAt:"2026-10-11T05:00:00Z"}});
const load=async()=>renderToStaticMarkup(await PromptDailyComparison(props));

test("the comparison needs one read of the same day and condition and says when it has none",async t=>{
    const fetch=respond(t,()=>body(reported));
    assert.match(await load(),/與同日議題逐頻道對照/);
    assert.equal(fetch.mock.callCount(),1);
    const url=new URL(String((fetch.mock.calls[0]!.arguments as unknown[])[0]));
    assert.deepEqual([url.pathname.split("/api/v1/")[1],url.searchParams.get("date"),url.searchParams.get("condition")],["ai/days","2026-10-11","all"]);
    fetch.mock.mockImplementation(async()=>body({...reported,date:"2026-10-10"}));
    assert.match(await load(),/目前讀不到，無法逐頻道對照/);
    fetch.mock.mockImplementation(async()=>new Response(null,{status:503}));
    assert.match(await load(),/目前讀不到，無法逐頻道對照/);
    fetch.mock.mockImplementation(async()=>body({...reported,source:"none",rows:[]}));
    assert.match(await load(),/沒有可讀的頻道摘要/);
});
