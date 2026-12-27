import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {createRequire,registerHooks} from 'node:module';
import {renderToStaticMarkup} from 'react-dom/server';
import {blockedReason,omittedReason,promptCondition,promptFilters,promptHref,promptPeriod,promptPeriodHref,shiftDay,taipeiDay} from './ai-day-prompt-preview';
import {renderSettled} from './render-settled';
test('a preview period is Taipei days and custom periods keep condition, type and limit in the query',()=>{
 assert.deepEqual(promptPeriod({from:'2026-10-16T16:00:00.000Z',to:'2026-10-17T15:59:59.000Z'}),{from:'2026-10-17',to:'2026-10-17',custom:false});
 assert.deepEqual(promptPeriod({from:'2026-10-10T16:00:00.000Z',to:'2026-10-17T15:59:59.000Z'}),{from:'2026-10-11',to:'2026-10-17',custom:true});
 assert.equal(promptPeriod(undefined),null);
 assert.equal(promptPeriodHref('2026-10-11','2026-10-17','green',{type:'week',limit:'50',date:'x',from:'y'}),'/ai/days/prompt?from=2026-10-11&to=2026-10-17&condition=green&type=week&limit=50');
 assert.equal(promptPeriodHref('2026-10-11','2026-10-17','all'),'/ai/days/prompt?from=2026-10-11&to=2026-10-17');
 assert.equal(omittedReason('no_qualifying_events'),'這個媒體沒有符合 legacy prompt 條件的事件。');
 assert.equal(omittedReason('other'),'未納入提示詞（other）。');
});
test('switchers move date and condition into the TS path and keep type and limit',()=>{
 assert.equal(promptCondition('/ai/days/2026-10-17/green/prompt',{}),'green');
 assert.equal(promptCondition('/ai/days/prompt',{condition:'world'}),'world');
 assert.equal(promptCondition('/ai/days/2026-10-17/prompt',{}),'all');
 assert.equal(promptHref('2026-10-16','all',{type:'oneday',limit:'50',date:'x',condition:'blue'}),'/ai/days/2026-10-16/prompt?type=oneday&limit=50');
 assert.equal(promptHref('2026-10-16','neutral'),'/ai/days/2026-10-16/neutral/prompt');
 assert.equal(taipeiDay('2026-10-16T16:00:00.000Z'),'2026-10-17');
 assert.equal(taipeiDay(undefined),null);
 assert.equal(shiftDay('2026-03-01',-1),'2026-02-28');
 assert.deepEqual(promptFilters('blue',{},1000),[['condition','blue'],['type','oneday'],['limit','1000']]);
 assert.equal(blockedReason('no_source_events'),'沒有符合條件的媒體事件（no_source_events）');
 assert.equal(blockedReason('other'),'other');
});

test('preview counts refer to current sources and link to the same day and condition only for a single day',async t=>{
 const hook=registerHooks({
  resolve(specifier,context,next){
   return next(specifier,specifier==='server-only'?{...context,conditions:[...context.conditions,'react-server']}:context);
  },
 });
 const {AiDayPromptBoard}:typeof import('../components/ai/AiDayPromptBoard')=createRequire(import.meta.url)('../components/ai/AiDayPromptBoard');
 hook.deregister();
 const period={from:'2026-10-10T16:00:00Z',to:'2026-10-11T15:59:59Z'};
 const data={period,media:[],bounds:{min:3,max:25},sourceCount:0,sourceLimit:120,omitted:0,prompt:'',promptVersion:'test',schema:{},blocked:'no_source_events',notes:[]};
 t.mock.method(globalThis,'fetch',async()=>Response.json({
  data,
  meta:{schemaVersion:1,timezone:'Asia/Taipei',coverage:{},warnings:[],requestedAt:'2026-10-11T05:00:00Z'},
 }));
 const render=async()=>renderSettled(await AiDayPromptBoard({path:'/ai/days/prompt',apiPath:'ai/days/prompt',search:{condition:'blue'}}));
 const html=await render();
 const summary=html.slice(html.indexOf('id="prompt-preview"'),html.indexOf('<details>',html.indexOf('id="prompt-preview"')));
 assert.match(summary,/本次模擬納入 0 個頻道、0 則事件，共 .*0 次影片引用.*預覽依目前資料重選來源.*href="\/ai\/days\/2026-10-11\/blue">同日議題.*仍可能有引用/s);
 assert.doesNotMatch(summary,/要求模型|至少須引用/);
 assert.match(html,/沒有符合條件的媒體事件.*預覽如何選取來源與組合提示詞.*至少須引用 1 支影片.*要求模型產出 3–25 個議題.*<\/details>/s);
 assert.doesNotMatch(html.slice(html.indexOf('id="prompt-preview"')),/輸出事件數|3 – 25/);
 // The comparison is part of the finished page, even when the same-day topics cannot be read.
 // The published day's comparison leads, and the technical preview follows.
 assert.ok(html.indexOf('同日議題目前讀不到')<html.indexOf('id="prompt-preview"'));
 assert.doesNotMatch(html,/正在對照同日議題/);assert.match(html,/同日議題目前讀不到/);
 period.to='2026-10-13T15:59:59Z';
 // An omitted channel gives its reason in plain words; the stored field and code open below it.
 Object.assign(data,{omitted:1,omittedMedia:[{channelId:7,title:'合成頻道',sourcePk:'9',reason:'no_qualifying_events'}],sourceChecks:{status:'complete',truncated:false,
  required:{dataType:'oneday',producer:'CLI',condition:'blue',sourceLimit:120,minimumVideos:1},
  channels:[{channelId:7,title:'合成頻道',included:false,passed:['period'],failed:'event_videos',conditionTags:null,records:null,events:{total:1,named:1,unique:1,described:1,validVideoIds:1,qualified:0,maxVideos:0}}]}});
 const omitted=(await render()).split('未納入的媒體')[1]!.replace(/<[^>]+>/g,'');
 assert.match(omitted,/^單則事件最多引用 0 支影片，未達 1 支。 1 個查證條件.*event_videos.*要求：單則至少引用 1 支影片實際：單則最多 0 支合成頻道/);
 const custom=await render();
 assert.match(custom,/跨日範圍僅供預覽/);
 assert.doesNotMatch(custom,/>同日議題<|正在對照同日議題/);
});
