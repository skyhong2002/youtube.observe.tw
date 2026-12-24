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
import {findAiDate,findAiDates,type AiDateQuery} from './ai-date-evidence';
import type {ReadApi} from '../components/people/observation-recovery';
import {defaultPeriod} from '../components/people/default-window';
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
const dateChoices=(html:string)=>html.split('aria-label="已核對有資料的日期"')[1]?.split('</nav>')[0]??'';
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
 assert.deepEqual(await findAiDates(found.read,query),[{direction:'較早',period:'2026-10-11',detail:'1 個每日議題',href:'/ai/days/2026-10-11/green'}]);
 assert.deepEqual(found.calls,['ai/periods?condition=green&from=2026-10-13&to=2026-10-27&limit=200','ai/days?condition=green','ai/days?date=2026-10-11&condition=green']);
 for(const answer of [day({date:'2026-10-20'}),day({rows:[]}),day({date:'not-a-day'}),null])assert.deepEqual(await findAiDates(reader(()=>answer).read,query),[]);
 assert.deepEqual(await findAiDates((()=>new Promise(()=>{})) as ReadApi,query,5),[]);
 assert.deepEqual(await findAiDates((()=>{throw new Error('down');}) as unknown as ReadApi,query),[]);
});

test('hours confirm their own newest date with the kept conditions, else point to the daily topics as such',async()=>{
 const query=(search:Search)=>({kind:'hours' as const,condition:'green',date:'2026-10-20',path:'/ai/hours',search});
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

test('the hint separates unknown, confirmed and daily-only dates',()=>{
 const hint=(props:Parameters<typeof AiDateHint>[0])=>render(createElement(AiDateHint,props));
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
 const html=await settled(await AiPeriodsBoard({apiPath:'ai/periods',path:'/ai/periods',search:{from:'2026-10-16',to:'2026-10-23'},title:'跨日',family:'ai'}) as ReactElement);
 assert.match(html,/2026-10-16 至 2026-10-23 沒有可用的每日 AI 議題.*這 8 天都沒有可列出的事件/s);
 assert.doesNotMatch(html,/aria-label="期間統計"/);
 assert.ok(hrefs(html).includes('/ai/periods?from=2026-10-04&to=2026-10-11'));
 assert.equal(urls.length,3);
});

const periodFilters=(from:string,to:string)=>[{key:'from',label:'從',type:'date' as const,value:from},{key:'to',label:'到',type:'date' as const,value:to}];
const noSources={...meta,coverage:{sourceRows:0}};
const emptyPeriod={data:report({filters:periodFilters('2026-10-03','2026-10-10')}),meta:noSources};
const filledPeriod=report({rows:[{date:'2026-10-11',event:'交通'}],total:1,filters:periodFilters('2026-10-04','2026-10-11')});

test('a bare periods page whose default period is verifiably empty shows the checked one and links back',async()=>{
 const found=reader(path=>path==='ai/days'?day():filledPeriod);
 const view=await defaultPeriod(found.read,'ai/periods',{},emptyPeriod);
 assert.equal(view.data,filledPeriod);
 assert.deepEqual([view.search,view.window],[{from:'2026-10-04',to:'2026-10-11'},{original:{from:'2026-10-03',to:'2026-10-10',days:8}}]);
 assert.deepEqual(found.calls,['ai/days?','ai/periods?from=2026-10-04&to=2026-10-11&limit=200']);
 for(const search of [{condition:'green'},{month:'2026-10'},{from:'2026-10-03',to:'2026-10-10'},{type:'oneday'},{offset:'0'}])
  assert.deepEqual((await defaultPeriod(found.read,'ai/periods',search,emptyPeriod)).window,{});
 // Stored topics that were withheld or unreadable are not an empty period.
 for(const coverage of [{sourceRows:2,withheldSources:2},{}] as ReportMeta['coverage'][])
  assert.deepEqual((await defaultPeriod(found.read,'ai/periods',{},{...emptyPeriod,meta:{...meta,coverage}})).window,{});
 assert.equal(found.calls.length,2);
});

test('an unmatched, partial, failed or slow alternative keeps the default period and what was established',async()=>{
 for(const answer of [report(),{...filledPeriod,filters:periodFilters('2026-10-03','2026-10-10')},{...filledPeriod,rows:[{date:'2026-10-12',event:'交通'}]},{...filledPeriod,total:0},null]){
  const view=await defaultPeriod(reader(path=>path==='ai/days'?day():answer).read,'ai/periods',{},emptyPeriod);
  assert.equal(view.data,emptyPeriod.data);assert.equal(view.window.original,undefined);
  assert.equal(view.window.checked?.status,'daily');
 }
 const inside=reader(()=>day({date:'2026-10-08'}));await defaultPeriod(inside.read,'ai/periods',{},emptyPeriod);
 assert.equal(inside.calls.length,1);
 let calls=0;
 const slow=(async()=>{calls++;await new Promise(resolve=>setTimeout(resolve,20));return {ok:true,response:{data:day(),meta}};}) as unknown as ReadApi;
 assert.equal((await defaultPeriod(slow,'ai/periods',{},emptyPeriod,1)).window.checked,null);
 await new Promise(resolve=>setTimeout(resolve,35));assert.equal(calls,1);
});

test('the switched periods page is labelled, and a failed lookup is not repeated by the empty state',async t=>{
 let filled=true;const urls:string[]=[];
 t.mock.method(globalThis,'fetch',async(input:string|URL|Request)=>{
  const url=new URL(String(input instanceof Request?input.url:input)),to=url.searchParams.get('to');urls.push(url.search);
  return url.pathname.endsWith('/ai/days')?Response.json({data:day(),meta}):to?filled?Response.json({data:filledPeriod,meta:noSources}):Response.json({},{status:503}):Response.json(emptyPeriod);
 });
 const page=async()=>settled(await AiPeriodsBoard({apiPath:'ai/periods',path:'/ai/periods',search:{},title:'跨日',family:'ai'}) as ReactElement);
 const html=await page();
 assert.match(html,/比預設迄日晚 1 天.*預設期間沒有議題.*顯示已核對的 2026-10-04 至 2026-10-11.*查看原期間.*2026-10-03 至 2026-10-10.*期間事件.*交通/s);
 // Without one stored summary, the four columns taken from summaries are explained rather than drawn empty.
 assert.match(html,/這段期間的事件都沒有彙整統計，因此不列影片數/);assert.equal(html.match(/<th /g)?.length,4);
 assert.ok(hrefs(html).includes('/ai/periods?from=2026-10-03&to=2026-10-10'));
 assert.ok(hrefs(html).includes('/ai/periods?from=2026-10-04&to=2026-10-11&condition=green'));
 assert.match(form(html),/name="from"[^>]*value="2026-10-04"/);assert.equal(urls.length,3);
 filled=false;urls.length=0;
 const empty=await page();
 assert.match(empty,/2026-10-03 至 2026-10-10 沒有可用的每日 AI 議題.*看 2026-10-11 每日議題/s);
 assert.doesNotMatch(empty,/預設期間沒有議題|正在核對/);assert.equal(urls.length,3);
});

test('a switched period longer than one page is listed in full before its days are counted',async t=>{
 const all=Array.from({length:240},(_,i)=>({...filledPeriod.rows[0]!,date:`2026-10-${String(11-Math.floor(i/30)).padStart(2,'0')}`}));
 let later=true;
 t.mock.method(globalThis,'fetch',async(input:string|URL|Request)=>{
  const url=new URL(String(input instanceof Request?input.url:input)),offset=Number(url.searchParams.get('offset')??0);
  if(url.pathname.endsWith('/ai/days'))return Response.json({data:day(),meta});
  if(!url.searchParams.has('to'))return Response.json(emptyPeriod);
  if(offset&&!later)return Response.json({},{status:503});
  return Response.json({data:{...filledPeriod,rows:all.slice(offset,offset+200),total:240,limit:200,offset},meta:noSources});
 });
 const page=async()=>settled(await AiPeriodsBoard({apiPath:'ai/periods',path:'/ai/periods',search:{},title:'跨日',family:'ai'}) as ReactElement);
 assert.match(await page(),/240 個事件.*8 \/ 8 天有每日議題，0 個有彙整統計。/s);
 later=false;
 assert.match(await page(),/本頁列出的議題中，7 \/ 8 天有每日議題，0 個有彙整統計。/s);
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
 assert.match(empty,/2026-10-12 沒有可呈現的頻道事件.*已核對有資料的日期.*較早.*2026-10-11.*1 則頻道事件/s);assert.doesNotMatch(empty,/這個範圍尚無資料/);
 assert.ok(urls.includes('channels/39/ai/days?date=2026-10-19&days=15&limit=200'));
 assert.equal(urls.filter(url=>url==='channels/39/ai/days?date=2026-10-11').length,2);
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
 assert.equal(hrefs(plain).filter(h=>h.startsWith('/ai/events/9/wall')).length,2);assert.equal(plain.match(/核對全部來源影片/g)?.length,1);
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
 const [found]=await findAiDates(result.read,{kind:'days',condition:'green',date:'2026-10-20',type:'custom'});
 assert.deepEqual(result.calls,['ai/periods?condition=green&type=custom&from=2026-10-13&to=2026-10-27&limit=200','ai/days?condition=green&type=custom','ai/days?date=2026-10-11&condition=green&type=custom']);
 assert.equal(found?.href,'/ai/days/2026-10-11/green?type=custom');
});

test('the Oct 8 gap links to both Oct 10 and 11 only after opening each channel day',async t=>{
 const apiPath='channels/990001/ai/days',path='/'+apiPath;
 const urls=serve(t,(route,q)=>{
  if(route!==apiPath)return null;
  const date=q.get('date');
  const data=(from:string,to:string,dates:string[],total=dates.length)=>({
   ...report({rows:dates.map(date=>({date,title:'合成事件',eventHref:path+'?pk=31&event=合成事件'})),total}),period:{from,to}
  });
  if(q.has('days'))return data('2026-10-01','2026-10-15',['2026-10-11','2026-10-10','2026-10-10'],300);
  if(date==='2026-10-08')return data(date,date,[]);
  if(date==='2026-10-10'||date==='2026-10-11')return data(date,date,[date]);
  return null;
 });
 const page=await ExpandedReport({apiPath,path,search:{date:'2026-10-08'},title:'頻道每日議題',family:'channels'});
 const html=await settled(page as ReactElement);
 const choices=dateChoices(html);
 assert.deepEqual(hrefs(choices),[path+'?date=2026-10-10',path+'?date=2026-10-11']);
 assert.match(choices,/較晚.*2026-10-10.*1 則頻道事件.*較晚.*2026-10-11.*1 則頻道事件/s);
 assert.doesNotMatch(choices,/最近|最接近|300 則|2 則|pk=|event=/);
 assert.deepEqual(urls,[apiPath+'?date=2026-10-08',apiPath+'?date=2026-10-15&days=15&limit=200',
  apiPath+'?date=2026-10-10',apiPath+'?date=2026-10-11']);
});

test('daily choices prefer both sides, preserve filters and use the selected daily topic counts',async t=>{
 const urls=serve(t,(path,q)=>{
  if(q.get('condition')!=='green'||q.get('type')!=='custom')return null;
  if(path==='ai/periods')return report({total:400,rows:['14','10','10','08','05','04'].map(d=>({date:'2026-10-'+d}))});
  return day({date:q.get('date'),condition:'green',dataType:'custom',rows:[topic,topic,topic]});
 });
 const board=(rows:TopicRow[])=>createElement(AiDailyBoard,{data:day({date:'2026-10-08',condition:'green',rows}),dated:true,type:'custom'});
 await settled(board([topic]));
 assert.deepEqual(urls,[]);
 const html=await settled(board([]));
 assert.deepEqual(urls,['ai/periods?condition=green&type=custom&from=2026-10-01&to=2026-10-15&limit=200',
  'ai/days?date=2026-10-05&condition=green&type=custom','ai/days?date=2026-10-10&condition=green&type=custom']);
 const choices=dateChoices(html);
 assert.deepEqual(hrefs(choices),['/ai/days/2026-10-05/green?type=custom','/ai/days/2026-10-10/green?type=custom']);
 assert.match(choices,/較早.*3 個每日議題.*較晚.*3 個每日議題.*保留「泛綠」條件。其他日子仍可能有資料/s);
 assert.doesNotMatch(choices,/最近|最接近|400 個/);
});

test('a candidate, including a default day, cannot confirm a different condition, type, day or empty page',async()=>{
 const query:AiDateQuery={kind:'days',date:'2026-10-08',condition:'green',type:'custom'};
 const valid=day({condition:'green',dataType:'custom'});
 for(const invalid of [{condition:'all'},{dataType:'oneday'},{date:'2026-10-09'},{source:'none'},{rows:[]}]){
  const source=reader((path,q)=>path==='ai/periods'?report({rows:[{date:'2026-10-10'}]})
   :!q.date?valid:{...valid,date:q.date,...invalid});
  assert.deepEqual(await findAiDates(source.read,query),[]);
  assert.equal(source.calls.length,4);
 }
});

test('a multi-day choice verifies the same span and reports the whole target total',async()=>{
 const query:AiDateQuery={kind:'channel',channelId:'39',from:'2026-10-02',to:'2026-10-08',days:7};
 const source=reader((_path,q)=>{
  if(q.limit)return report({rows:[{date:q.date==='2026-10-01'?'2026-09-30':'2026-10-10'}]});
  const period=q.date==='2026-09-30'?{from:'2026-09-24',to:q.date}:{from:'2026-10-10',to:'2026-10-10'};
  return {...report({rows:[{date:period.to,title:'合成事件'}],total:52}),period};
 });
 assert.deepEqual(await findAiDates(source.read,query),[{period:'2026-09-24 至 2026-09-30',detail:'52 則頻道事件',
  href:'/channels/39/ai/days?date=2026-09-30&days=7',direction:'較早'}]);
 assert.deepEqual(source.calls.slice(2),['channels/39/ai/days?date=2026-09-30&days=7','channels/39/ai/days?date=2026-10-10&days=7']);
});

test('a shared deadline keeps completed choices and prevents any follow-up read after expiry',async()=>{
 const query:AiDateQuery={kind:'days',date:'2026-10-08',condition:'all'};
 let finish!:()=>void;
 const pending=new Promise<void>(resolve=>{finish=resolve;});
 const source=reader((path,q)=>path==='ai/periods'?report({rows:[{date:'2026-10-07'},{date:'2026-10-09'}]}):day({date:String(q.date)}));
 let active=0,peak=0;
 const slow:ReadApi=async<T>(path:string,q?:Search,options?:{optional?:boolean})=>{
  peak=Math.max(peak,++active);
  try{
   if(q?.date==='2026-10-09')await pending;
   return await source.read<T>(path,q,options);
  }finally{active--;}
 };
 const found=await findAiDates(slow,query,20);
 assert.deepEqual(found.map(item=>item.period),['2026-10-07']);
 assert.equal(peak,2);
 finish();
 await new Promise<void>(resolve=>setImmediate(resolve));
 assert.equal(source.calls.length,3);
 assert.equal(found.length,1);
 const late=reader(()=>report({rows:[{date:'2026-10-09'}]}));
 let resume!:()=>void;
 const wait=new Promise<void>(resolve=>{resume=resolve;});
 const blocked:ReadApi=async<T>(path:string,q?:Search,options?:{optional?:boolean})=>{
  await wait;
  return late.read<T>(path,q,options);
 };
 assert.deepEqual(await findAiDates(blocked,query,5),[]);
 resume();
 await new Promise<void>(resolve=>setImmediate(resolve));
 assert.equal(late.calls.length,1);
});

test('a reserved condition still lands on the daily report and a regrouped daily result is valid',async()=>{
 const source=reader(path=>path==='ai/periods'?report():day({condition:'prompt',source:'channel-summaries',dataType:null,dailyId:null}));
 const choices=await findAiDates(source.read,{kind:'days',condition:'prompt',date:'2026-10-08'});
 assert.equal(choices[0]?.href,'/ai/days/2026-10-11?condition=prompt');
 assert.equal(source.calls.at(-1),'ai/days?date=2026-10-11&condition=prompt');
});

test('stale or inconsistent channel days do not become links, even from the default response',async()=>{
 const source=reader((_path,q)=>{
  if(q.days)return report({rows:['11','10','09','08','07','06'].map(d=>({date:'2026-10-'+d}))});
  const date=String(q.date??'2026-10-11');
  const rows=date==='2026-10-09'?[]:[{title:'合成事件',date:q.date?'2026-10-08':date}];
  return {...report({rows,total:1}),period:{from:date,to:date}};
 });
 const choices=await findAiDates(source.read,{kind:'channel',channelId:'39',from:'2026-10-08',to:'2026-10-08',days:1});
 assert.deepEqual(choices,[]);
 assert.deepEqual(source.calls.map(url=>url.split('?')[1]),['date=2026-10-15&days=15&limit=200','date=2026-10-07',
  'date=2026-10-09','limit=1','date=2026-10-11']);
});
