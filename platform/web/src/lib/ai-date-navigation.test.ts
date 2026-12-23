import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire,registerHooks} from 'node:module';
import {createElement,type ReactElement} from 'react';
import {renderToReadableStream,renderToStaticMarkup} from 'react-dom/server';
import {ImageConfigContext} from 'next/dist/shared/lib/image-config-context.shared-runtime';
import {imageConfigDefault} from 'next/dist/shared/lib/image-config';
import config from '../../next.config';
import {AiDailyBoard} from '../components/AiDailyBoard';
import {AiDateHint} from '../components/ai/AiDateControls';
import {channelDailyList} from '../components/ai/ChannelDailyList';
import {ChannelEventBoard} from '../components/ai/ChannelEventBoard';
import {EventSources} from '../components/ai/EventSources';
import {findAiDate,type AiDateQuery} from './ai-date-evidence';
import type {ReadApi} from '../components/people/observation-recovery';
import type {Search} from './api';
import type {ReportData} from './report-contract';
import type {AiDaysData,ReportMeta,TopicRow} from '../../../api/src/contracts';
import type {ChannelEventDetail} from '../../../shared/channel-event-link';

// The boards read through the server-only client. Every test replaces fetch, so none reaches an API.
const hook=registerHooks({resolve:(specifier,context,next)=>next(specifier,specifier==='server-only'?{...context,conditions:[...context.conditions,'react-server']}:context)});
test.after(()=>hook.deregister());
const load=createRequire(import.meta.url);
const {AiHoursBoard}:typeof import('../components/ai/AiHoursBoard')=load('../components/ai/AiHoursBoard');
const {AiPeriodsBoard}:typeof import('../components/ai/AiPeriodsBoard')=load('../components/ai/AiPeriodsBoard');
const {AiEventBoard}:typeof import('../components/ai/AiEventBoard')=load('../components/ai/AiEventBoard');
const {ExpandedReport}:typeof import('../components/ExpandedReport')=load('../components/ExpandedReport');

const A='AbCdEfGh001',B='AbCdEfGh002';
const meta:ReportMeta={schemaVersion:1,requestedAt:'2026-10-20T05:00:00Z',updatedAt:null,timezone:'Asia/Taipei',source:'mariadb',dataset:'live',coverage:{},warnings:[]};
const topic:TopicRow={id:'9:0',dailyId:9,title:'交通',channelCount:1,networkCount:1,videoCount:1,score:1,keywords:[],people:[],unresolvedReferences:[],
 evidence:[{channelId:1,channelTitle:'甲台',event:'交通事件',videoIds:[A,B],keywords:[],people:[],source:{table:'urt_channel_ai',id:1}}]};
const day=(extra:Partial<AiDaysData>={}):AiDaysData=>({date:'2026-10-11',dateFrom:null,dateTo:null,dailyId:9,dataType:'oneday',condition:'all',rows:[topic],channels:1,source:'daily-cache',updatedAt:null,rawVideoRows:null,sourceChannels:1,...extra});
const report=(extra:Partial<ReportData>={}):ReportData=>({title:'報表',columns:[],rows:[],total:0,limit:200,offset:0,...extra});
const wrap=(element:ReactElement)=>createElement(ImageConfigContext.Provider,{value:{...imageConfigDefault,...config.images}},element);
const render=(element:ReactElement)=>renderToStaticMarkup(wrap(element));
/** Waits for the looked-up date, unlike renderToStaticMarkup, which keeps the pending text. */
async function settled(element:ReactElement){const stream=await renderToReadableStream(wrap(element));await stream.allReady;return (await new Response(stream).text()).replaceAll('<!-- -->','');}
const hrefs=(html:string)=>[...html.matchAll(/href="([^"]*)"/g)].map(m=>decodeURIComponent(m[1]!.replaceAll('&amp;','&')));
const form=(html:string)=>html.match(/<form[^>]*>.*?<\/form>/s)?.[0]??'';

/** Answers by path and query and records every read, so a guess or an extra probe fails. */
function reader(answer:(path:string,search:Search)=>unknown){
 const calls:string[]=[];
 const read=(async(path:string,search:Search={},options?:{optional?:boolean})=>{
  assert.equal(options?.optional,true);
  const kept=Object.fromEntries(Object.entries(search).filter(([,v])=>v!==undefined)) as Record<string,string>;
  calls.push(path+'?'+new URLSearchParams(kept));const data=answer(path,kept);
  return data?{ok:true,response:{data,meta}}:{ok:false,status:503,code:'X'};
 }) as ReadApi;
 return {read,calls};
}
function serve(t:{mock:typeof test.mock},answer:(path:string,query:URLSearchParams)=>unknown){
 const urls:string[]=[];
 t.mock.method(globalThis,'fetch',async(input:string|URL|Request)=>{
  const url=new URL(String(input instanceof Request?input.url:input)),path=url.pathname.replace('/api/v1/','');
  urls.push(path+url.search);const data=answer(path,url.searchParams);
  return data?Response.json({data,meta}):Response.json({},{status:404});
 });
 return urls;
}

test('a daily empty state offers only another day that the daily report returned with topics',async()=>{
 const query:AiDateQuery={kind:'days',condition:'green',date:'2026-10-20'};
 const found=reader(()=>day({condition:'green'}));
 assert.deepEqual(await findAiDate(found.read,query),{status:'confirmed',date:'2026-10-11',period:'2026-10-11',detail:'1 個每日議題',href:'/ai/days/2026-10-11/green'});
 assert.deepEqual(found.calls,['ai/days?condition=green']);
 for(const answer of [day({date:'2026-10-20'}),day({rows:[]}),day({date:'not-a-day'}),null])assert.equal(await findAiDate(reader(()=>answer).read,query),null);
 assert.equal(await findAiDate((()=>new Promise(()=>{})) as ReadApi,query,5),null);
 assert.equal(await findAiDate((()=>{throw new Error('down');}) as unknown as ReadApi,query),null);
});

test('hours confirm their own newest date with the kept conditions, else point to the daily topics as such',async()=>{
 const query=(search:Search):AiDateQuery=>({kind:'hours',condition:'green',date:'2026-10-20',path:'/ai/hours',search});
 const search={date:'2026-10-20',condition:'green',type:'each',offset:'200'};
 const own=reader(()=>report({total:3,rows:[{}],filters:[{key:'date',label:'日期',type:'date',value:'2026-10-18'}]}));
 assert.deepEqual(await findAiDate(own.read,query(search)),{status:'confirmed',period:'2026-10-18',detail:'3 個每小時議題',href:'/ai/hours?condition=green&type=each&date=2026-10-18'});
 assert.deepEqual(own.calls,['ai/hours?condition=green&type=each&limit=1']);
 const daily=reader(path=>path==='ai/days'?day():report());
 assert.equal((await findAiDate(daily.read,query(search)))?.status,'daily');
 // The page without a date is already the newest one; it is not read twice.
 const newest=reader(path=>path==='ai/days'?day():report());await findAiDate(newest.read,query({condition:'green'}));
 assert.deepEqual(newest.calls,['ai/days?condition=green']);
});

test('a period is offered at the same length only after the period report returned rows for it',async()=>{
 const query:AiDateQuery={kind:'periods',condition:'all',from:'2026-10-16',to:'2026-10-23',month:null,path:'/ai/periods',search:{type:'oneday',offset:'200'}};
 const rows=[{date:'2026-10-11'},{date:'2026-10-11'},{date:'2026-10-09'}];
 const found=reader(path=>path==='ai/days'?day():report({rows,total:3}));
 assert.deepEqual(await findAiDate(found.read,query),{status:'confirmed',period:'2026-10-04 至 2026-10-11',detail:'3 個事件，2 天有每日議題',href:'/ai/periods?type=oneday&from=2026-10-04&to=2026-10-11'});
 assert.deepEqual(found.calls,['ai/days?','ai/periods?type=oneday&from=2026-10-04&to=2026-10-11&limit=200']);
 const month=reader(path=>path==='ai/days'?day():report({rows,total:900}));
 assert.deepEqual(await findAiDate(month.read,{...query,from:'2026-12-01',to:'2026-12-31',month:'2026-12',search:{month:'2026-12'}}),
  {status:'confirmed',period:'2026-10',detail:'900 個事件',href:'/ai/periods?month=2026-10'});
 // Daily topics regrouped from channel summaries are not in the period report: say daily, not period.
 assert.equal((await findAiDate(reader(path=>path==='ai/days'?day():report()).read,query))?.status,'daily');
 const inside=reader(()=>day({date:'2026-10-20'}));
 assert.equal((await findAiDate(inside.read,query))?.href,'/ai/days/2026-10-20');assert.equal(inside.calls.length,1);
});

test('the hint separates checking, unknown, confirmed and daily-only dates',()=>{
 const hint=(props:Parameters<typeof AiDateHint>[0])=>render(createElement(AiDateHint,props));
 assert.match(hint({}),/role="status".*正在核對/);
 assert.match(hint({found:null}),/目前無法確認其他有資料的日期/);assert.doesNotMatch(hint({found:null}),/<a /);
 const found={period:'2026-10-11',detail:'3 個議題',href:'/x'};
 assert.match(hint({found:{...found,status:'confirmed'},kept:'「泛綠」條件'}),/可確認有資料的日期.*2026-10-11.*切換到 2026-10-11.*保留「泛綠」條件。其他日子仍可能有資料/);
 assert.match(hint({found:{...found,status:'daily'},kept:'「泛綠」條件'}),/看 2026-10-11 每日議題.*這份報表當日未必有資料/);
 assert.doesNotMatch(hint({found:{...found,status:'daily'},kept:'「泛綠」條件'}),/保留/);
});

test('the daily board opens any date with its condition, and a condition switch stays on the day',()=>{
 for(const dated of [true,false]){
  const html=render(createElement(AiDailyBoard,{data:day({condition:'green'}),dated})),jump=form(html);
  assert.match(jump,/action="\/ai\/days"/);assert.match(jump,/type="hidden" name="condition" value="green"/);
  assert.match(jump,/type="date"[^>]*name="date"[^>]*value="2026-10-11"/);assert.doesNotMatch(jump,/name="(pk|event|topic)"/);
  assert.ok(hrefs(html).includes('/ai/days/2026-10-11/blue'));
  assert.equal(jump.includes('回到最新'),dated);
 }
 assert.doesNotMatch(form(render(createElement(AiDailyBoard,{data:day(),dated:true}))),/name="condition"/);
});

test('an empty hourly page names its date and never offers an unchecked neighbour as data',async t=>{
 const filters=(date:string)=>[{key:'date',label:'日期',type:'date' as const,value:date},{key:'condition',label:'範圍',type:'text' as const,value:'green'}];
 serve(t,(path,query)=>path==='ai/hours'?query.has('date')?report({filters:filters('2026-10-20')}):report({total:2,filters:filters('2026-10-18')}):null);
 const search={date:'2026-10-20',condition:'green'};
 const html=await settled(await AiHoursBoard({apiPath:'ai/hours',path:'/ai/hours',search,title:'每小時',family:'ai'}) as ReactElement);
 assert.match(html,/2026-10-20 「泛綠」條件沒有可用的每小時 AI 摘要.*切換到.*2026-10-18/s);
 const empty=html.slice(html.indexOf('沒有可用的每小時'));
 assert.ok(hrefs(empty).includes('/ai/hours?condition=green&date=2026-10-18'));assert.ok(hrefs(empty).includes('/ai/days/2026-10-20/green'));
 assert.doesNotMatch(empty,/看 2026-10-19/);assert.match(form(html),/name="condition" value="green"/);
 assert.doesNotMatch(form(html),/type="hidden" name="date"/);
});

test('an empty period leads with a checked range instead of two zero cards',async t=>{
 const urls=serve(t,(path,query)=>path==='ai/days'?day():query.get('to')==='2026-10-11'?report({rows:[{date:'2026-10-11'}],total:1})
  :report({filters:[{key:'from',label:'從',type:'date',value:'2026-10-16'},{key:'to',label:'到',type:'date',value:'2026-10-23'}]}));
 const html=await settled(await AiPeriodsBoard({apiPath:'ai/periods',path:'/ai/periods',search:{},title:'跨日',family:'ai'}) as ReactElement);
 assert.match(html,/2026-10-16 至 2026-10-23 沒有可用的每日 AI 議題.*這 8 天都沒有可列出的事件/s);
 assert.doesNotMatch(html,/aria-label="期間統計"/);
 assert.ok(hrefs(html).includes('/ai/periods?from=2026-10-04&to=2026-10-11'));
 assert.equal(urls.length,3);
});

test('a channel day states its date and switches days without the stored record of the page being left',()=>{
 const path='/channels/39/ai/days',href=path+'?pk=31&event=甲';
 const data={...report({rows:[{date:'2026-10-11',title:{value:'甲',href},videos:1}],total:1}),period:{from:'2026-10-05',to:'2026-10-11'}};
 const list=channelDailyList(path+'/2026-10-11',data);assert.ok(list);assert.equal(list.days,7);
 const week={key:'sources',title:'來源',columns:[],rows:[{type:'week'}]};
 assert.equal(channelDailyList(path,{...data,rows:[],total:0,sections:[week]}),null);
 assert.equal(channelDailyList(path,{...data,rows:[],total:8,offset:10}),null);
});

test('dated and empty channel paths keep the heading, the date form and a confirmed way out',async t=>{
 const path='/channels/39/ai/days',event=path+'?pk=31&event=%E7%94%B2';
 const filled={...report({title:'甲台 AI 重點整理',rows:[{date:'2026-10-11',title:'甲',eventHref:event,videos:1}],total:1}),period:{from:'2026-10-11',to:'2026-10-11'}};
 const urls=serve(t,(_path,query)=>query.get('date')==='2026-10-12'?{...report({title:'甲台 AI 重點整理'}),period:{from:'2026-10-12',to:'2026-10-12'}}:filled);
 const page=async(date:string)=>settled(await ExpandedReport({apiPath:'channels/39/ai/days',path:path+'/'+date,search:{date},title:'頻道每日議題',family:'channels'}) as ReactElement);
 const html=await page('2026-10-11');
 assert.match(html,/2026-10-11 頻道事件/);assert.match(form(html),/action="\/channels\/39\/ai\/days".*name="date"/s);
 const nav=hrefs(html).filter(h=>h.startsWith(path+'?date='));
 assert.ok(nav.includes(path+'?date=2026-10-10')&&nav.includes(path+'?date=2026-10-12'));
 assert.ok(nav.every(h=>!/pk=|event=|item=|snapshot=|daily=/.test(h)));
 const empty=await page('2026-10-12');
 assert.match(empty,/2026-10-12 沒有可呈現的頻道事件.*切換到.*2026-10-11/s);assert.doesNotMatch(empty,/這個範圍尚無資料/);
 assert.ok(urls.includes('channels/39/ai/days?limit=1'));
});

test('event sources and channel citations state the title source and the publication time or its absence',()=>{
 const videos=[{id:A,channelId:1,title:'甲的影片',publishedAt:'2026-10-11T10:00:00Z'},{id:B,channelId:1,title:'',publishedAt:null}];
 const sources=render(createElement(EventSources,{data:{dailyId:9,topics:[topic],videos:videos as never}}));
 assert.match(sources,/影片標題與發布時間取自本站目前收錄的資料/);
 assert.match(sources,/甲的影片.*<time dateTime="2026-10-11T10:00:00Z"[^>]*>發布 10\/11 18:00<\/time>/);
 assert.match(sources,/標題未收錄，以影片編號代替 · 發布時間未收錄/);
 assert.match(render(createElement(EventSources,{data:{dailyId:9,topics:[topic],videos:[]}})),/未核對到同頻道影片.*標題與發布時間無法取得/);
 const event:ChannelEventDetail={channelId:39,date:'2026-10-11',title:'事件',description:'',channelTitle:'甲台',category:'',angle:'',camp:'',snapshot:false,keywords:[],people:[],places:[],invalidReferences:0,related:[],
  videos:[{videoId:A,title:'甲的影片',publishedAt:'2026-10-11T10:00:00Z',status:'本地同頻道影片'},{videoId:B,title:B,status:'本地同頻道影片'}]};
 const html=render(createElement(ChannelEventBoard,{meta,path:'/channels/39/ai/days',search:{pk:'31',event:'事件',item:'0'},data:{...report(),channelEvent:event}}));
 assert.match(html,/標題與發布時間取自本站目前收錄的資料.*發布 10\/11 18:00/s);
 assert.equal(html.match(/發布時間未收錄/g)?.length,1);assert.equal(html.match(/標題未收錄，以影片編號代替/g)?.length,1);
 assert.match(form(html),/name="date"/);assert.doesNotMatch(form(html),/name="(pk|event|item)"/);
});

test('AI citations show the stored title and time, and the event page links its source wall once beside the tab',async t=>{
 const citation=(id:string)=>({id,rawId:id,media:'甲台',href:`https://www.youtube.com/watch?v=${id}`,verification:'stored-reference'});
 const data=(summaries:unknown[])=>({id:9,dailyId:9,title:'交通',date:'2026-10-11',topic,topics:[topic],idKind:'daily',analyses:[],videos:[{id:A,channelId:1,title:'甲的影片',publishedAt:'2026-10-11T10:00:00Z'}],
  resolution:{requestedTitle:'交通',canonicalTitle:'交通',kind:'exact',sourceDailyId:9,topicIds:['9:0']},presentation:{summaries,people:null,media:null},evidenceCoverage:{}});
 let summaries:unknown[]=[];
 serve(t,path=>path==='ai/days/9/events'?data(summaries):path.endsWith('/related')
  ?{dailyId:9,event:'交通',date:'2026-10-11',coverage:{status:'ready',channels:1,aiChannels:1,networks:1,videos:0},terms:{people:[],events:[]},rows:[],possible:[],possibleTotal:0,pageSize:20}:null);
 const page=async()=>settled(await AiEventBoard({apiPath:'ai/days/9/events',title:'事件',path:'/ai/days/9/events',search:{event:'交通'}}) as ReactElement);
 const plain=await page();
 assert.match(plain,/其他頻道相關影片.*1 個頻道在談/s);
 assert.equal(hrefs(plain).filter(h=>h.startsWith('/ai/events/9/wall')).length,2);assert.equal(plain.match(/用影片牆核對全部來源/g)?.length,1);
 summaries=[{analysisId:1,title:'摘要',description:'',keywords:[],media:[],facts:[{headline:'事實一',citation:citation(A)},{headline:'事實二',citation:citation(B)}],opinions:[]}];
 const analysed=await page(),facts=analysed.slice(analysed.indexOf('事實一'));
 assert.match(facts,/甲的影片.*發布 10\/11 18:00.*事實二.*AbCdEfGh002.*標題與發布時間未收錄/s);
});

test('an explicit daily data type follows the condition, date and verified recovery',async()=>{
 const html=render(createElement(AiDailyBoard,{data:day({condition:'green'}),dated:true,type:'custom'}));
 assert.match(form(html),/name="type" value="custom"/);
 const links=hrefs(html);
 assert.ok(links.includes('/ai/days/2026-10-10/green?type=custom'));
 assert.ok(links.includes('/ai/days/2026-10-11/blue?type=custom'));
 assert.ok(links.includes('/ai/days?condition=green&type=custom'));
 const result=reader(()=>day({condition:'green',dataType:'custom'}));
 const found=await findAiDate(result.read,{kind:'days',condition:'green',date:'2026-10-20',type:'custom'});
 assert.deepEqual(result.calls,['ai/days?condition=green&type=custom']);
 assert.equal(found?.href,'/ai/days/2026-10-11/green?type=custom');
});
