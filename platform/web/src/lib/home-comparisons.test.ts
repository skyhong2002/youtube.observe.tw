import assert from 'node:assert/strict';
import {createRequire, registerHooks} from 'node:module';
import {test, type TestContext} from 'node:test';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {ReportTable} from '../components/ReportTable';
import {KeywordRankingView} from '../components/KeywordRanking';
import {LiveTable} from '../components/DataViews';
import type {HomeKeywordSummary, LiveRow, ReportMeta} from '../../../api/src/contracts';
import type {ReportColumn} from './report-contract';

// Exercise the server output with fixture responses only. CSS geometry and
// JavaScript scrolling are checked separately in the visual review.
const load=createRequire(import.meta.url);
const hook=registerHooks({
 resolve(specifier, context, next) {
  return next(specifier,specifier==='server-only'?{...context,conditions:[...context.conditions,'react-server']}:context);
 },
 load(url,context,next){
  if(url.endsWith('.module.css'))return {format:'commonjs',source:'module.exports={}',shortCircuit:true};
  return next(url,context);
 },
});
const {default:HomePage}:typeof import('../app/_home/HomePage')=load('../app/_home/HomePage');
const {default:Compare}:typeof import('../app/compare/titles/page')=load('../app/compare/titles/page');
const {VocabularyReport}:typeof import('../components/VocabularyReport')=load('../components/VocabularyReport');
hook.deregister();

const meta:ReportMeta={schemaVersion:1,requestedAt:'2026-12-23T00:00:00Z',updatedAt:'2026-12-22T23:31:00Z',timezone:'Asia/Taipei',source:'mariadb',dataset:'fixture',warnings:[],coverage:{}};
function responses(t:TestContext,data:Record<string,unknown>){
 t.mock.method(globalThis,'fetch',async(url:string)=>{
  const key=new URL(url).pathname.split('/api/v1/')[1];
  return Object.hasOwn(data,key)?Response.json({data:data[key],meta}):new Response(null,{status:404});
 });
}
const keywords={from:'2026-10-04T16:00:00Z',to:'2026-10-11T10:00:00Z',updatedAt:'2026-10-11T11:00:00Z',rows:[],status:'synchronized',sourceVideos:1,freshVideos:1} as unknown as HomeKeywordSummary;
test('home and ranking distinguish the selected publication cutoff from the newest homepage update',async t=>{
 const exploration={keywords,categories:{status:'available',rows:[]}};
 responses(t,{home:{exploration,events:[],live:[],channels:[],summary:{channels:0,videos:0,liveChannels:0,liveViewers:0}}});
 const home=renderToStaticMarkup(await HomePage());
 const caption=home.slice(home.indexOf('id="home-cloud-heading"'),home.indexOf('id="home-keyword-ranking"'));
 assert.match(home,/id="home-masthead"/);
 assert.match(caption,/data-keyword-state="empty">近七日已完成比對 1 支影片，沒有符合排行條件的共同詞彙/);
 const ranking=renderToStaticMarkup(createElement(KeywordRankingView,{exploration:{keywords},meta}));
 for(const html of [caption,ranking]){
  assert.match(html,/影片發布 10\/05–10\/11/);
  assert.match(html,/資料截至 <time dateTime="2026-10-11T10:00:00Z">2026\/10\/11 18:00/);
 }
 assert.match(ranking,/首頁資料更新於 2026\/12\/23/);
});

test('comparison identifies the shared characters, both sources and the unmarked length fallback',async t=>{
 const video=(id:string,title:string)=>({id,title,channelTitle:id});
 responses(t,{videos:{rows:[]},'videos/left':{video:video('left','交通計畫')},'videos/right':{video:video('right','交通回應')},'videos/long':{video:video('long','甲'.repeat(501))}});
 const render=async(right:string)=>renderToStaticMarkup(await Compare({searchParams:Promise.resolve({left:'left',right})}));
 const html=await render('right');
 assert.match(html,/兩個標題依序相同的字元/);
 assert.equal(html.match(/<mark [^>]*>交通<\/mark>/g)?.length,2);
 for(const side of ['left','right'])assert.ok(html.includes('href="/videos/'+side+'"'));
 const long=await render('long');
 assert.doesNotMatch(long,/<mark /);
 assert.match(long,/標題超過比較長度上限/);
 assert.ok(long.includes('甲'.repeat(501)));
});

test('vocabulary exclusion messages stay readable for both windows',async t=>{
 responses(t,{vocabulary:{rows:[{key:'test',term:'交通',articleCount:1,media:[],rankingEligibility:{today:null,week:'upstream-no-equal-or-category'}}],total:1,limit:50,offset:0}});
 const html=renderToStaticMarkup(await VocabularyReport({search:{},path:'/vocabulary'}));
 assert.match(html,/<td class="[^"]*whitespace-normal[^"]*"><div [^>]*><span [^>]*>過去24小時：可列入排行<\/span><span [^>]*>近七日：不列入排行：新聞分類詞或上游排除詞/);
});

test('daily rank matrices pin rank, keep date order and start at the latest end only for ascending dates',()=>{
 const rank:ReportColumn={key:'rank',label:'名次',kind:'number'};
 const dates=['2026-10-10','2026-10-11'].map(key=>({key,label:key}));
 const props={rows:[{rank:1,'2026-10-10':null,'2026-10-11':{value:'交通',href:'/keywords/traffic/videos',detail:'差值 2 · 當日 3 · 期間合計 5'}}],label:'逐日排名對照'};
 const ascending=ReportTable({...props,columns:[rank,...dates]});
 assert.equal(ascending.props.children.at(-1).props.startAtEnd,true);
 assert.equal(ReportTable({...props,columns:[rank,...dates.reverse()]}).props.children.at(-1).props.startAtEnd,false);
 const html=renderToStaticMarkup(ascending);
 assert.match(html,/table-lead sticky[^>]*>名次<\/th>.*2026-10-10.*2026-10-11/);
 assert.match(html,/href="\/keywords\/traffic\/videos".*交通.*差值 2 · 當日 3 · 期間合計 5/);
});

test('people matrix separates topic counts, explicit zero and unavailable reasons',()=>{
 const columns:ReportColumn[]=[{key:'date',label:'日期',kind:'date'},{key:'person_0',label:'甲',kind:'number'},{key:'person_1',label:'乙',kind:'number'}];
 const rows=[{date:'2026-10-11',person_0:{value:0,detail:'1 個議題提及；0 部影片引用；部分分析尚未發布'},person_1:{value:null,detail:'分析尚未發布'}}];
 const html=renderToStaticMarkup(createElement(ReportTable,{columns,rows,label:'人物逐日影片引用矩陣'}));
 assert.match(html,/table-lead sticky[^>]*>日期<\/th>/);
 assert.match(html,/>0 部影片引用<\/span><small [^>]*>1 個議題提及；部分分析尚未發布/);
 assert.match(html,/無觀測值.*>分析尚未發布<\/small>/);
});

test('group phone headings keep the median basis, original columns and unknowns',()=>{
 const columns:ReportColumn[]=[{key:'group',label:'分組'},{key:'views',label:'已觀測影片累計觀看加總',kind:'number'},{key:'viewsMedian',label:'日觀看總量中位數（有值日）',kind:'number'},{key:'videosMedian',label:'日影片數中位數（有值日）',kind:'number'}];
 const html=renderToStaticMarkup(createElement(ReportTable,{columns,rows:[{group:'甲',views:0,viewsMedian:0,videosMedian:null}],label:'排行'}));
 assert.match(html,/中位數只計有值日/);
 assert.match(html,/日觀看總量中位數（有值日）.*日觀看<br\/>中位數/);
 assert.match(html,/>0<\/td>.*無觀測值/);
});

test('live peaks keep the original evidence and explain a lower master record once',()=>{
 const live={id:'test',title:'直播',currentViewers:300,todayPeak:400,allTimePeak:310,trend:[],tags:[],youtubeUrl:''} as unknown as LiveRow;
 const render=(allTimePeak:number|null)=>renderToStaticMarkup(createElement(LiveTable,{rows:[{...live,allTimePeak}]}));
 const html=render(310);
 assert.match(html,/觀測日峰值.*最後在線、當日取樣與每日紀錄.*直播摘要另行更新/);
 assert.match(html,/>400<\/td>.*>310<\/td>/);
 for(const peak of [400,500,null])assert.doesNotMatch(render(peak),/直播摘要另行更新/);
});

test('a home snapshot does not label an old live count as current',async t=>{
 const live={id:'FixtureLive',title:'測試直播',channelTitle:'範例頻道',currentViewers:300,todayPeak:400,updatedAt:'2026-10-11T10:00:00Z'};
 responses(t,{home:{exploration:{keywords,categories:{status:'available',rows:[]}},events:[],live:[live,{...live,id:'same-stamp',updatedAt:meta.updatedAt}],channels:[],summary:{channels:0,videos:0,liveChannels:1,liveViewers:300}}});
 const html=renderToStaticMarkup(await HomePage());
 assert.match(html,/觀測已過期 · 72 天前/);
 assert.match(html,/各直播最後觀測加總（未去重）/);
 assert.match(html,/最近記錄 300 人.*最後觀測 2026\/10\/11/s);
 assert.match(html,/最近記錄 300 人.*最後觀測 2026\/12\/23/s);
 assert.doesNotMatch(html,/>直播中<|目前在線 300 人/);
});

test('live snapshots age out after the source query window and missing timestamps stay unknown',async()=>{
 const {observationAge}=await import('../components/ObservationAge');
 const stamp='2026-10-11T10:00:00Z',at=Date.parse(stamp);
 assert.equal(observationAge(stamp,at+3599999),null);
 assert.equal(observationAge(stamp,at+3600000),'1 小時前');
 assert.equal(observationAge(stamp,at+86400000),'1 天前');
 assert.match(observationAge(null,at)!,/無法確認/);
});

test('one observation gives its value, date and complete table without a misleading trend line',async()=>{
 const {TimeChart}=await import('../components/Charts');
 const html=renderToStaticMarkup(createElement(TimeChart,{points:[{time:'2026-10-11',value:0}],label:'在線',unit:'人'}));
 assert.match(html,/0 人.*2026.*唯一有效觀測.*查看數值表格/s);
 assert.doesNotMatch(html,/role="img"/);
});

test('a lone home topic lets readers compare one source summary per known channel', async t=>{
 const exploration={keywords,categories:{status:'available',rows:[]}};
 const evidence=[1,1,2,3,4].map((channelId,i)=>({channelId,channelTitle:'合成頻道'+channelId,event:'報導角度'+i,videoIds:[],keywords:[],people:[]}));
 const topic={id:'one',dailyId:9,title:'交通',channelCount:4,videoCount:0,keywords:[],people:[],evidence,unresolvedReferences:[]};
 responses(t,{home:{exploration,events:[topic],live:[],channels:[],summary:{channels:0,videos:0,liveChannels:0,liveViewers:0}}});
 const home=renderToStaticMarkup(await HomePage());
 assert.match(home,/來源頻道摘要.*合成頻道1.*合成頻道2.*合成頻道3/);
 assert.equal(home.match(/報導角度\d/g)?.length,3);
 assert.doesNotMatch(home,/報導角度4/);
});
