import assert from 'node:assert/strict';
import {test} from 'node:test';
import {detailFacts,detailLabel,sortEvidence,sortLiveRows} from '../components/LiveSortable';

const rows=[
 {key:'a',values:{current:30,channel:'乙台',start:Date.parse('2026-10-23T01:00:00Z'),trend:null}},
 {key:'b',values:{current:90,channel:'甲台',start:null,trend:0.5}},
 {key:'c',values:{current:30,channel:'丙台',start:Date.parse('2026-10-24T01:00:00Z'),trend:-0.2}},
];
const keys=(list:typeof rows)=>list.map(row=>row.key);

test('live rows keep the viewer ranking until a column is chosen',()=>{
 assert.equal(sortLiveRows(rows,null),rows);
});

test('numbers and start times sort both ways; ties keep the ranking order',()=>{
 assert.deepEqual(keys(sortLiveRows(rows,{key:'current',descending:true})),['b','a','c']);
 assert.deepEqual(keys(sortLiveRows(rows,{key:'current',descending:false})),['a','c','b']);
 assert.deepEqual(keys(sortLiveRows(rows,{key:'start',descending:true})),['c','a','b']);
});

test('unknown values stay last in either direction',()=>{
 assert.deepEqual(keys(sortLiveRows(rows,{key:'start',descending:false})),['a','c','b']);
 assert.deepEqual(keys(sortLiveRows(rows,{key:'trend',descending:true})),['b','c','a']);
 assert.deepEqual(keys(sortLiveRows(rows,{key:'trend',descending:false})),['c','b','a']);
});

test('channel names compare as Traditional Chinese text',()=>{
 const expected=[...rows].sort((x,y)=>x.values.channel.localeCompare(y.values.channel,'zh-Hant-TW')).map(row=>row.key);
 assert.deepEqual(keys(sortLiveRows(rows,{key:'channel',descending:false})),expected);
});

import {playerReport,previewAudio,previewPlace,readPreviewAudio} from '../components/LivePreview';
test('the live preview opens large under the thumbnail, above it near the bottom, inside the viewport',()=>{
 const viewport={width:1280,height:900};
 assert.deepEqual(previewPlace({left:114,top:261,bottom:342},viewport),{left:114,top:350,width:720,height:405});
 const low=previewPlace({left:114,top:758,bottom:839},viewport);
 assert.equal(low.top+low.height,750);
 assert.ok(low.top>=64);
 const narrow=previewPlace({left:300,top:100,bottom:160},{width:390,height:844});
 assert.deepEqual([narrow.width,narrow.left],[374,8]);
});

test('the preview plays with sound once the page was used, then follows the reader\'s saved choice',()=>{
 assert.deepEqual(previewAudio(null,false),{muted:true,volume:null});
 assert.deepEqual(previewAudio(null,true),{muted:false,volume:null});
 assert.deepEqual(previewAudio({muted:true,volume:40},true),{muted:true,volume:40});
 assert.deepEqual(previewAudio({muted:false,volume:30},false),{muted:true,volume:30});
 assert.deepEqual(readPreviewAudio('{"muted":false,"volume":30}'),{muted:false,volume:30});
 assert.deepEqual(readPreviewAudio('{"muted":true,"volume":900}'),{muted:true,volume:null});
 for(const raw of [null,'','not json','{"volume":30}','[]'])assert.equal(readPreviewAudio(raw),null);
});

test('only YouTube player info reports are read from postMessage',()=>{
 assert.deepEqual(playerReport('{"event":"infoDelivery","info":{"muted":true,"volume":55,"playerState":1,"currentTime":3}}'),{muted:true,volume:55,playerState:1});
 assert.deepEqual(playerReport({event:'initialDelivery',info:{volume:20}}),{volume:20});
 for(const data of ['{"event":"onReady"}','oops',null,{event:'infoDelivery',info:{muted:'yes'}}])assert.deepEqual(playerReport(data)??{},{});
});

import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {AppRouterContext} from 'next/dist/shared/lib/app-router-context.shared-runtime';
import {menuShift} from '../components/LiveDisclosure';
import {LiveCurrent,peakDate,sampleGap} from '../components/LiveCurrent';
import {agedTabs} from '../components/LiveReportMenu';
import {FetchedAt} from '../components/RefreshControl';
import {observationAge} from '../components/ObservationAge';
import type {LiveRow} from './api';

const live:LiveRow={id:'test',title:'交通現場',currentViewers:300,todayPeak:400,allTimePeak:310,
   channelId:3,youtubeChannelId:'test',channelTitle:'交通台',description:'',thumbnail:null,
   publishedAt:null,startedAt:null,views:null,likes:null,comments:null,
   partialLogEvidence:true,trend:[{time:'2026-10-11T09:55:00Z',value:400},{time:'2026-10-11T09:59:00Z',value:350}],
   updatedAt:'2026-10-11T10:00:00Z',tags:[],youtubeUrl:'https://www.youtube.com/watch?v=test'};
const router={refresh(){},replace(){},push(){},prefetch(){},back(){},forward(){}} as never;
const current=(rows:LiveRow[],props={})=>renderToStaticMarkup(createElement(AppRouterContext.Provider,{value:router},
   createElement(LiveCurrent,{rows,total:rows.length,asOf:'2026-10-11T10:01:00Z',...props})));
const phone=(html:string)=>html.match(/<ul aria-label="直播觀測清單".*?<\/ul>/s)![0];

test('phone cards lead with the dated last count and same-day peak; samples and summary peak open on demand',()=>{
 const html=current([live],{offset:20,complete:'/live/current?limit=200'});
 const sort=html.match(/<select.*?<\/select>/s)![0];
 assert.deepEqual(Array.from(sort.matchAll(/<option value="([^"]+)"/g),m=>m[1]),['current','todayPeak','trend','channel','tags','start','allTimePeak']);
 assert.match(sort,/value="current" selected="">最後觀測在線.*取樣增減率/s);
 assert.match(html,/目前高到低，切換排序方向/);
 const [closed,opened]=phone(html).split('<details');
 assert.match(closed!,/原始排名 21.*最後觀測在線.*>300<.*10\/11 18:00.*觀測日峰值.*>400<.*10\/11 當日 · 部分取樣/s);
 assert.doesNotMatch(closed!,/摘要峰值|取樣增減率/);
 assert.match(opened!,/17:55–17:59 · 400 → 350 人（−12\.5%，2 筆）.*摘要峰值.*>310 人.*低於觀測日峰值.*2026-10-11 18:00（台北時間）.*href="\/live\/videos\/test\/trend".*YouTube 原始來源/s);
 assert.doesNotMatch(html,/載入全部直播後排序/);
 assert.match(html,/每 60 秒檢查.*立即.*更新/s);
 assert.match(html,/<noscript>.*無法換排序或自動檢查/s);
});

test('missing live evidence stays unknown instead of becoming zero, a trend or a start time',()=>{
 const html=phone(current([{...live,updatedAt:null,trend:[],allTimePeak:null,youtubeUrl:'https://example.test/x',publishedAt:'2026-10-11T08:00:00Z'}]));
 assert.match(html,/觀測時間未記錄.*尚無當日取樣.*摘要峰值<\/dt><dd[^>]*>—<.*發布時間.*開播時間尚未取得/s);
 assert.doesNotMatch(html,/<polyline|YouTube 原始來源|低於觀測日峰值/);
 const zero=phone(current([{...live,trend:[{time:'2026-10-11T09:55:00Z',value:0},{time:'2026-10-11T09:59:00Z',value:9}]}]));
 assert.match(zero,/0 → 9 人（2 筆）/);
 assert.match(current([]),/目前沒有符合條件的直播觀測/);
 assert.doesNotMatch(current([],{offset:50}),/目前沒有符合條件/);
});

test('a peak takes the Taipei date of its own evidence just after midnight',()=>{
 const asOf='2026-10-11T16:05:00Z',before='2026-10-11T15:58:00Z';
 assert.equal(peakDate({...live,trend:[],todayPeak:300,updatedAt:null},asOf),'');
 assert.match(phone(current([{...live,trend:[],todayPeak:300,updatedAt:null}])),/日期未記錄/);
 assert.equal(peakDate({...live,trend:[],todayPeak:300,updatedAt:before},asOf),'2026-10-11');
 assert.equal(peakDate({...live,trend:[],todayPeak:500,updatedAt:before},asOf),'2026-10-12');
 assert.equal(peakDate({...live,trend:[{time:'2026-10-11T16:01:00Z',value:400}],updatedAt:before},asOf),'2026-10-12');
});

test('a chosen sort surfaces the value a closed card leaves out and repeats nothing else',()=>{
 const row={evidence:{allTimePeak:'摘要峰值 310 人'}};
 assert.equal(sortEvidence(row,{key:'allTimePeak',descending:true}),'摘要峰值 310 人');
 assert.equal(sortEvidence(row,{key:'todayPeak',descending:true}),null);
 assert.equal(sortEvidence(row,null),null);
});

test('opening a card does not repeat the reading its sort already shows, and the entry names only what is left',()=>{
 const detail={facts:[{key:'trend',name:'取樣',content:'t'},{key:'allTimePeak',name:'摘要峰值',content:'p'},{key:'observed',content:'o'},{key:'start',content:'s'},{key:'tags',content:'g'}]};
 const row={detail,evidence:{trend:'t',allTimePeak:'p',start:'s',tags:'g'}};
 const left=(key:string|null)=>detailFacts(row,key?{key,descending:true}:null);
 for(const key of [null,'current','todayPeak','channel'])assert.deepEqual(left(key),detail.facts);
 for(const key of ['trend','allTimePeak','start','tags'])assert.deepEqual(left(key),detail.facts.filter(fact=>fact.key!==key));
 assert.equal(detailLabel(left(null)),'取樣、摘要峰值與來源');
 assert.equal(detailLabel(left('trend')),'摘要峰值與來源');
 assert.equal(detailLabel(left('allTimePeak')),'取樣與來源');
});

test('a sample log that trails the last observation states the gap and never replaces either reading',()=>{
 assert.deepEqual(sampleGap(live),{minutes:1,difference:50});
 assert.equal(sampleGap({...live,updatedAt:null}),null);
 assert.equal(sampleGap({...live,trend:[]}),null);
 assert.equal(sampleGap({...live,updatedAt:'2026-10-11T09:59:00Z'}),null);
 assert.equal(sampleGap({...live,updatedAt:'2026-10-11T09:58:00Z'}),null);
 const html=current([live]),table=html.slice(html.indexOf('<table'));
 assert.match(phone(html),/另一份取樣日誌，末筆比最後觀測早 1 分、多 50 人；首筆到最後觀測為 −25\.0%。/);
 assert.match(table,/>300<\/strong>.*−12\.5%.*17:55–17:59.*不含最後觀測.*<\/summary>.*400 → 350 人 · 2 筆.*算到 18:00 為 −25\.0%.*末筆較最後觀測早 1 分<.*>多 50 人</s);
 assert.match(phone(current([{...live,currentViewers:1350,updatedAt:'2026-10-11T12:04:00Z'}])),/早 2 小時 5 分、少 1,000 人/);
 assert.match(phone(current([{...live,currentViewers:350,updatedAt:'2026-10-11T10:59:00Z'}])),/早 1 小時、人數相同/);
 assert.doesNotMatch(current([{...live,updatedAt:'2026-10-11T09:59:00Z'}]),/較最後早|末筆比最後觀測早/);
});

test('an opened filter menu scrolls into view without hiding its button under the site header',()=>{
 assert.equal(menuShift(400,700,844,61),0);
 assert.equal(menuShift(500,1000,844,61),164);
 assert.equal(menuShift(100,1000,844,61),31);
 assert.equal(menuShift(40,1000,844,61),0);
});

import {renderToReadableStream} from 'react-dom/server';
import {createRequire,registerHooks} from 'node:module';
// These server components read the API; pick the server entry of Next's marker for them only.
const load=createRequire(import.meta.url),hook=registerHooks({resolve(specifier,context,next){
 return next(specifier,specifier==='server-only'?{...context,conditions:[...context.conditions,'react-server']}:context);
}});
const {LiveControls,liveConditions}:typeof import('../components/LiveControls')=load('../components/LiveControls');
const {ReportPage}:typeof import('./report-pages')=load('./report-pages');
hook.deregister();
test('live controls name the report and every filter while closed, and forms keep the research query',async()=>{
 const search={q:'交通',hours:'24',tagid:'5',not:'1,2',channelIds:'7'};
 assert.deepEqual(liveConditions(search,'10/11 18:00'),{full:'交通 · 同時符合 1 項、排除 2 項 · 截至 10/11 18:00 前 24 小時內開播',short:'4 項',detailed:true});
 assert.deepEqual(liveConditions({or:'1,2,12,13,14,81'}),{full:'新聞政治頻道 · 不限開播時間',short:'新聞政治頻道',detailed:false});
 const original=globalThis.fetch;
 globalThis.fetch=async()=>new Response('{}',{status:404});
 try{
  const stream=await renderToReadableStream(createElement(LiveControls,{search,path:'/live/current',asOf:'10/11 18:00',meta:{coverage:{}} as never}));
  await stream.allReady;
  const html=await new Response(stream).text();
  assert.match(html,/aria-label="直播報表".*最新觀測排行.*<details[^>]*class="[^"]*live-controls.*已套用條件.*4 項/s);
  // Wide screens show the same controls without opening anything: a second copy outside the disclosure.
  const wide=html.slice(html.indexOf('live-filters'));
  assert.match(wide,/^live-filters hidden [^"]*lg:block/);
  assert.match(wide,/aria-label="頻道範圍".*name="q".*分類.*排除.*name="hours".*>套用<.*已套用<\/span>.{0,20}交通/s);
  assert.match(html,/<details[^>]*class="[^"]*live-controls lg:hidden/);
  assert.equal(html.match(/<details[^>]*name="live-controls"/g)?.length,2);
  assert.doesNotMatch(html,/<details[^>]* open/);
  // Both panels open in the page flow: an overlay shares a layer with the table header that follows the page.
  const panels=[...html.matchAll(/<\/summary><div class="([^"]*)"/g)].map(m=>m[1]!);
  assert.equal(panels.length,2);
  for(const classes of panels)assert.doesNotMatch(classes,/(?:^|\s)(?:absolute|fixed|z-)/);
  for(const [name,value] of [['q','交通'],['tagid','5'],['not','1,2'],['channelIds','7']])assert.match(html,new RegExp(`name="${name}"[^>]*value="${value}"`),name);
  assert.match(html,/<option value="24" selected="">/);
  // Both copies submit exactly the same fields, and no id is shared between them.
  const forms=[...html.matchAll(/<form[^>]*action="\/live\/current".*?<\/form>/gs)].map(m=>[...m[0].matchAll(/<(?:input|select)[^>]*name="([^"]+)"[^>]*>/g)].map(f=>[f[1],f[0].match(/ value="([^"]*)"/)?.[1]??'']));
  assert.equal(forms.length,2);assert.deepEqual(forms[0],forms[1]);
  assert.deepEqual(new Set(forms[1]!.map(([name])=>name)),new Set(['channelIds','q','tagid','not','hours']));
  const ids=[...html.matchAll(/ id="([^"]+)"/g)].map(m=>m[1]);assert.equal(new Set(ids).size,ids.length);
  assert.match(html,/action="\/live\/current" method="get"/);
 }finally{globalThis.fetch=original;}
});

test('the page puts an expired snapshot first, then one control row and the ranking, and a failed read claims no rows',async t=>{
 let status=200;
 t.mock.method(globalThis,'fetch',async()=>status===200?Response.json({data:{rows:[live],total:1,limit:50,offset:0},
  meta:{schemaVersion:1,timezone:'Asia/Taipei',coverage:{},warnings:[],updatedAt:live.updatedAt,requestedAt:'2026-10-12T12:00:00Z'}}):new Response(null,{status}));
 const page=async()=>{
  const stream=await renderToReadableStream(createElement(AppRouterContext.Provider,{value:router},
   createElement(ReportPage,{route:{kind:'live',apiPath:'live/current',title:'即時直播觀測',family:'live'} as never,search:{q:'交通'},path:'/live/current'})));
  await stream.allReady;return (await new Response(stream).text()).replace(/<!--.*?-->/g,'');
 };
 const html=await page();
 assert.match(html,/直播觀測紀錄<.*觀測已過期 · 1 天前.*無法確認仍在直播.*直播報表.*已套用條件.*交通 · 全部頻道 · 不限開播時間.*未去重.*直播觀測清單.*<table.*已顯示全部/s);
 status=503;
 const failed=await page();
 assert.match(failed,/資料暫時無法讀取.*重新讀取這一頁/s);
 assert.doesNotMatch(failed,/直播觀測清單|目前沒有符合條件/);
});

test('an empty scoped page offers the checked count of all channels and keeps the search',async t=>{
 t.mock.method(globalThis,'fetch',async(url:string)=>{const scoped=new URL(url).searchParams.has('or');
  return Response.json({data:{rows:scoped?[]:[live],total:scoped?0:12,limit:50,offset:0},meta:{schemaVersion:1,timezone:'Asia/Taipei',coverage:{},warnings:[],requestedAt:'2026-10-12T12:00:00Z'}});});
 const stream=await renderToReadableStream(createElement(AppRouterContext.Provider,{value:router},
  createElement(ReportPage,{route:{kind:'live',apiPath:'live/current',title:'即時直播觀測',family:'live'} as never,search:{or:'1,2,12,13,14,81',q:'交通'},path:'/live/current'})));
 await stream.allReady;const html=(await new Response(stream).text()).replace(/<!--.*?-->/g,'');
 assert.match(html,/「新聞政治頻道」範圍目前有 0 場直播觀測/);
 assert.match(html,/<a [^>]*bg-brand-700[^>]*href="\/live\/current\?q=%E4%BA%A4%E9%80%9A"[^>]*><span>改看全部頻道<\/span><span[^>]*>已核對 12 場/);
});

test('live totals identify a partial list and lower summary peaks retain both measurements',()=>{
 const html=current([live],{total:52});
 assert.match(html,/列出 1 場.*最後在線、當日取樣與每日紀錄.*來自另一份直播摘要/s);
 assert.match(html,/>400<\/b><small.*>310<\/small><small[^>]*>另次更新<.*低於日峰值/s);
 assert.match(phone(html),/低於觀測日峰值/);
 for(const allTimePeak of [400,500,null])assert.doesNotMatch(current([{...live,allTimePeak}]),/低於觀測日峰值/);
});

test('categories outside the live short list are said to exist, and a change from zero sorts as unknown',()=>{
 const html=current([{...live,tags:[],otherTags:2}]);
 assert.match(html,/頻道分類<\/dt><dd[^>]*><a [^>]*href="\/channels\/\d+"[^>]*>其他 2 項/);
 assert.doesNotMatch(current([{...live,tags:[],otherTags:0}]),/>其他 \d+ 項/);
 const rise=current([{...live,trend:[{time:'2026-10-11T09:55:00Z',value:0},{time:'2026-10-11T09:59:00Z',value:9}]}]);
 assert.match(rise,/無法計算.*不含最後觀測/s);assert.doesNotMatch(rise,/算到 18:00|Infinity|NaN/);
});

test('a list an hour past its own fetch is called the last observation and says when it was fetched',()=>{
 // The API only lists the hour before it is asked, so age comes from the reader's clock, never from the reply itself.
 const stamp='2026-10-11T10:00:00Z',requestedAt='2026-10-11T10:01:00Z',at=(time:string)=>observationAge(stamp,Date.parse(time));
 assert.equal(at(requestedAt),null);assert.equal(at('2026-10-11T10:59:59Z'),null);assert.equal(at('2026-10-11T12:30:00Z'),'2 小時前');
 const tabs=[{href:'/live/current',label:'最新觀測排行',current:true},{href:'/live/upcoming',label:'直播預告'}];
 assert.deepEqual(agedTabs(tabs,null),tabs);
 assert.deepEqual(agedTabs(tabs,'2 小時前').map(tab=>[tab.label,tab.href]),[['最後一次觀測','/live/current'],['直播預告','/live/upcoming']]);
 const fetched=(age:string|null)=>renderToStaticMarkup(createElement(FetchedAt,{age,requestedAt}));
 assert.match(fetched('2 小時前'),/本頁資料取得於 10\/11 18:01，之後未再更新/);assert.equal(fetched(null),'');
 // The server and the first client render use the reply's own time, so neither can disagree or expire early.
 const html=current([live],{updatedAt:stamp,asOf:requestedAt});assert.doesNotMatch(html,/本頁資料取得於/);
});
