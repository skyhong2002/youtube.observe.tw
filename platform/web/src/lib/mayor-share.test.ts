import assert from 'node:assert/strict';
import test from 'node:test';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {MayorShare,MayorSwitcher,MAYOR_EXPECTED_BUCKETS,coverageLabel,coverageSegments,mayorCoverage,mayorShares} from '../components/MayorShare';
import {TimeChart} from '../components/Charts';
import {coverageCount,coverageSeries,coverageTag,incompleteCoverageNote,type BucketCoverage} from './bucket-coverage';

const dates=['2026-10-09','2026-10-10','2026-10-11','2026-10-12'];
const series=(name:string,values:(number|null)[])=>({name,unit:'觀看引用',points:values.map((value,i)=>({time:dates[i]!,value}))});

test('shares fail closed when any candidate is missing; recorded zeros and all-zero dates stay 0',()=>{
 const [a,b]=mayorShares([series('甲',[0,30,null,10]),series('乙',[40,10,20,null])]);
 // Any missing candidate makes that date's denominator unknown: every share is null, never 100%.
 assert.deepEqual(a!.points.map(p=>p.value),[0,75,null,null]);
 assert.deepEqual(b!.points.map(p=>p.value),[100,25,null,null]);
 const none=mayorShares([series('甲',[null]),series('乙',[null])]);assert.deepEqual(none.map(s=>s.points[0]!.value),[null,null]);
 const zeros=mayorShares([series('甲',[0]),series('乙',[0])]);assert.deepEqual(zeros.map(s=>s.points[0]!.value),[0,0]);
 const nonFinite=mayorShares([series('甲',[5]),series('乙',[Number.NaN])]);assert.deepEqual(nonFinite.map(s=>s.points[0]!.value),[null,null]);
 // A shorter series means the other candidate is missing on the later dates.
 const short=mayorShares([series('甲',[1,2]),series('乙',[1])]);assert.deepEqual(short[0]!.points.map(p=>p.value),[50,null]);
});

test('coverage joins rows by date from observedBuckets only, unknown stays unknown',()=>{
 const rows=[{date:'2026-10-09',observedBuckets:28,'甲':0},{date:'2026-10-10',observedBuckets:27},{date:'2026-10-11',observedBuckets:23},{date:'2026-10-12',observedBuckets:19}];
 assert.deepEqual(mayorCoverage(rows,dates).map(c=>[c.observed,c.status]),[[28,'complete'],[27,'partial'],[23,'partial'],[19,'partial']]);
 // Row order does not matter; missing, null, non-integer, negative or >28 counts are unknown, never 0 or 28.
 const odd=mayorCoverage([{date:'2026-10-12',observedBuckets:19},{date:'2026-10-09',observedBuckets:null},{date:'2026-10-10',observedBuckets:'28'},{date:'2026-10-11',observedBuckets:29}],dates);
 assert.deepEqual(odd.map(c=>c.status),['unknown','unknown','unknown','partial']);
 assert.deepEqual(mayorCoverage(undefined,dates).map(c=>c.observed),[null,null,null,null]);
 assert.equal(mayorCoverage([{date:'2026-10-09',observedBuckets:0}],dates)[0]!.status,'partial');
 assert.equal(MAYOR_EXPECTED_BUCKETS,28);
});

test('coverage labels explain the four categories over seven days and distinguish unknown counts',()=>{
 assert.equal(coverageLabel({date:'d',observed:19,status:'partial'}),'來源涵蓋 19/28 筆紀錄（4 類 × 7 天），觀測未完整');
 assert.equal(coverageLabel({date:'d',observed:28,status:'complete'}),'來源涵蓋 28/28 筆紀錄（4 類 × 7 天）');
 assert.match(coverageLabel({date:'d',observed:null,status:'unknown'}),/涵蓋未知/);assert.match(coverageLabel(undefined),/涵蓋未知/);
 // Unknown is never presented as a known partial count.
 assert.doesNotMatch(coverageLabel({date:'d',observed:null,status:'unknown'}),/\d+\/28|未完整/);
 assert.deepEqual([coverageTag({date:'d',observed:28,status:'complete'}),coverageTag({date:'d',observed:19,status:'partial'}),coverageTag({date:'d',observed:null,status:'unknown'})],['','（未完整）','（涵蓋未知）']);
 assert.deepEqual([coverageCount({date:'d',observed:19,status:'partial'}),coverageCount({date:'d',observed:null,status:'unknown'})],['19/28','未知']);
 const note=incompleteCoverageNote(mayorCoverage([{date:'2026-10-11',observedBuckets:23},{date:'2026-10-12',observedBuckets:19}],dates))??'';
 assert.match(note,/^2026-10-09 涵蓋未知、2026-10-10 涵蓋未知、2026-10-11 23\/28、2026-10-12 19\/28 /);assert.match(note,/不代表聲量下降/);
 assert.equal(incompleteCoverageNote(mayorCoverage(dates.map(date=>({date,observedBuckets:28})),dates)),null);
 for(const c of [{date:'d',observed:19,status:'partial' as const},{date:'d',observed:null,status:'unknown' as const}])assert.doesNotMatch(coverageLabel(c),/頻道|目標|下降/);
});

test('chart segments: full-coverage zero stays solid; partial and unknown points are dashed hollow, nulls are gaps',()=>{
 const coverage=mayorCoverage([{date:'2026-10-09',observedBuckets:28},{date:'2026-10-10',observedBuckets:27},{date:'2026-10-11',observedBuckets:23},{date:'2026-10-12',observedBuckets:19}],dates);
 const guo=coverageSegments([0,12,8,null],coverage);
 // Oct 9 is a legitimate observed zero at 28/28: charted on the solid line and as the dashed line's start.
 assert.deepEqual(guo.solid,[0,null,null,null]);
 assert.deepEqual(guo.partial,[{value:0,hollow:false},{value:12,hollow:true},{value:8,hollow:true},null]);
 const allComplete=mayorCoverage(dates.map(date=>({date,observedBuckets:28})),dates);
 const full=coverageSegments([5,0,null,3],allComplete);assert.deepEqual(full.solid,[5,0,null,3]);assert.deepEqual(full.partial,[null,null,null,null]);
 const unknown=coverageSegments([1,2,3,4],mayorCoverage([],dates));assert.deepEqual(unknown.solid,[null,null,null,null]);assert.ok(unknown.partial.every(p=>p?.hollow));
 // A complete point next to a partial one with a null value does not start a dangling dashed segment.
 const gap=coverageSegments([5,null],[{date:'a',observed:28,status:'complete'},{date:'b',observed:20,status:'partial'}]);assert.deepEqual(gap.partial,[null,null]);
});

test('series: complete points get small solid markers (an isolated true zero stays visible), partial ones hollow',()=>{
 const coverage=[{date:'a',observed:20,status:'partial' as const},{date:'b',observed:28,status:'complete' as const},{date:'c',observed:null,status:'unknown' as const}];
 const [solid,partial]=coverageSeries('甲',[null,0,7],coverage,'#123456');
 assert.equal(solid!.name,'甲');assert.equal(partial!.name,'甲');
 assert.deepEqual(solid!.data,[null,0,null]);assert.equal(solid!.showSymbol,true);assert.equal(solid!.showAllSymbol,true);assert.equal(solid!.symbol,'circle');assert.ok(solid!.symbolSize>0);
 assert.deepEqual(partial!.data,[null,{value:0,symbol:'none',symbolSize:4},{value:7,symbol:'circle',symbolSize:4}]);assert.equal(partial!.lineStyle.type,'dashed');
});

const cov=(statuses:string)=>[...statuses].map((s,i)=>({date:`d${i}`,observed:s==='C'?28:s==='P'?20:null,status:(s==='C'?'complete':s==='P'?'partial':'unknown') as BucketCoverage['status']}));
/** Dashed series as [index, value, own point (marker drawn)] triples, one list per series, for compact assertions. */
const dashed=(values:(number|null)[],statuses:string)=>coverageSeries('甲',values,cov(statuses),'#000').slice(1).map(s=>(s.data as ({value:number;symbol:string}|null)[]).flatMap((p,i)=>p===null?[]:[[i,p.value,p.symbol==='circle']]));
/** Every pair of indices joined by a dashed segment (consecutive non-null points in one series). */
const dashedEdges=(values:(number|null)[],statuses:string)=>coverageSeries('甲',values,cov(statuses),'#000').slice(1).flatMap(s=>{const d=s.data as unknown[];return d.flatMap((p,i)=>p!==null&&d[i+1]!=null?[`${i}-${i+1}`]:[]);});

test('dashed runs never span a complete→complete interval (P,C,C,P)',()=>{
 assert.deepEqual(dashed([1,2,3,4],'PCCP'),[[[0,1,true],[1,2,false]],[[2,3,false],[3,4,true]]]);
 assert.deepEqual(dashedEdges([1,2,3,4],'PCCP'),['0-1','2-3']);
 // The solid series still carries the complete interval with markers.
 const [solid]=coverageSeries('甲',[1,2,3,4],cov('PCCP'),'#000');assert.deepEqual(solid!.data,[null,2,3,null]);
});
test('dashed runs: P,C,P is two runs sharing a complete neighbour; multiple and unknown runs; null gaps',()=>{
 assert.deepEqual(dashed([1,2,3],'PCP'),[[[0,1,true],[1,2,false]],[[1,2,false],[2,3,true]]]);
 // A run of several incomplete/unknown dates (mixed) is one series padded only at its ends.
 assert.deepEqual(dashed([1,2,3,4,5,6],'CPUCCU'),[[[0,1,false],[1,2,true],[2,3,true],[3,4,false]],[[4,5,false],[5,6,true]]]);
 assert.deepEqual(dashedEdges([1,2,3,4,5,6],'CPUCCU'),['0-1','1-2','2-3','4-5']);
 // A null inside a run breaks the dash; a null complete neighbour is not padded.
 assert.deepEqual(dashed([1,2,null,4,5],'CPPPC'),[[[0,1,false],[1,2,true],[3,4,true],[4,5,false]]]);
 assert.deepEqual(dashedEdges([1,2,null,4,5],'CPPPC'),['0-1','3-4']);
 assert.deepEqual(dashed([null,2,null],'CPC'),[[[1,2,true]]]);
 // A run with no finite value draws nothing; all-complete lines have no dashed series.
 assert.deepEqual(dashed([1,null,3],'CPC'),[]);assert.equal(coverageSeries('甲',[1,2],cov('CC'),'#000').length,1);
 // Every series shares the one legend name.
 assert.ok(coverageSeries('甲',[1,2,3,4],cov('PCCP'),'#000').every(s=>s.name==='甲'));
});
test('an isolated complete zero is a visible solid marker, not dropped or dashed',()=>{
 const series=coverageSeries('甲',[null,0,null],cov('CCC'),'#000');
 assert.equal(series.length,1);assert.deepEqual(series[0]!.data,[null,0,null]);assert.equal(series[0]!.showSymbol,true);
 const mixed=coverageSeries('甲',[null,0,null,7],cov('PCPP'),'#000');assert.deepEqual(mixed[0]!.data,[null,0,null,null]);
 assert.deepEqual(dashed([null,0,null,7],'PCPP'),[[[1,0,false],[3,7,true]]]);assert.deepEqual(dashedEdges([null,0,null,7],'PCPP'),[]);
});

test('raw candidate chart shows a coverage column and note only when coverage is given',()=>{
 const points=dates.map((time,i)=>({time,value:[0,12,null,8][i]!}));
 const coverage=mayorCoverage([{date:'2026-10-09',observedBuckets:28},{date:'2026-10-10',observedBuckets:27},{date:'2026-10-12',observedBuckets:19}],dates);
 const html=renderToStaticMarkup(createElement(TimeChart,{points,label:'甲',unit:'觀看引用',coverage}));
 assert.match(html,/<th class="[^"]*">有資料的分類日<\/th>/);assert.match(html,/>28\/28</);assert.match(html,/27\/28<small class="ml-1.5">未完整<\/small>/);assert.match(html,/未知<small class="ml-1.5">涵蓋未知<\/small>/);
 assert.match(html,/2026-10-10 27\/28/);assert.match(html,/不代表聲量下降/);
 // Raw values are preserved: the observed zero and the missing value keep their own rendering.
 assert.equal(html.match(/<tr [^>]*class="group/g)?.length,4);
 assert.match(html,/checked="".*只看有值日（3 \/ 4 天）.*<tr data-date-gap="true"[^>]*>.*2026-10-11/s);
 const plain=renderToStaticMarkup(createElement(TimeChart,{points,label:'甲',unit:'觀看引用'}));
 assert.doesNotMatch(plain,/有資料的分類日|不代表聲量下降/);
});
test('pending buckets make a fully covered date provisional, drawn dashed like other incomplete dates',async()=>{
 const {coverageSeries}=await import('./bucket-coverage');
 const dates=['2026-11-07','2026-11-08','2026-11-09'];
 const coverage=mayorCoverage([{date:'2026-11-07',observedBuckets:28,pendingBuckets:0},{date:'2026-11-08',observedBuckets:28,pendingBuckets:5},{date:'2026-11-09',observedBuckets:27,pendingBuckets:7}],dates);
 assert.deepEqual(coverage.map(c=>c.status),['complete','provisional','partial']);
 assert.equal(coverageLabel(coverage[1]),coverageLabel(coverage[0]));
 const [solid,...runs]=coverageSeries('甲',[1,2,3],coverage,'#000');
 assert.deepEqual(solid.data,[1,null,null]);assert.equal(runs.length,1);assert.equal(runs[0]!.lineStyle.type,'dashed');
});

test('an absent share date is distinct from a known date with unknown coverage',()=>{
 const render=(part:'chart'|'candidates',value:number|null,observedBuckets:number|null)=>renderToStaticMarkup(createElement(MayorShare,{
  part,city:'taipei',view:'raw',search:{},series:[series('甲',[value])],rows:[{date:dates[0],observedBuckets}]
 }));
 const chart=render('chart',null,0);
 assert.match(chart,/1 天來源未完整/);
 assert.doesNotMatch(chart,/0 個日期涵蓋未知|0 天未提供涵蓋數/);
 const empty=render('candidates',null,0);
 assert.match(empty,/人物查詢 <span[^>]*>本期無觀測值/);
 assert.doesNotMatch(empty,/涵蓋未知|0\.0%/);
 assert.match(render('candidates',0,null),/2026-10-09 人選占比.*0\.0%.*觀看引用占比（涵蓋未知）/);
 assert.match(render('candidates',0,19),/觀看引用占比（未完整）/);
});

test('empty mayor windows offer dated queries anchored to the chart, retaining metric and live view without claiming availability',()=>{
 const points=Array.from({length:30},(_,i)=>({time:new Date(Date.UTC(2026,8,11+i)).toISOString().slice(0,10),value:null}));
 const props={city:'taipei',view:'share' as const,search:{city:'taipei',days:'30',today:'1',offset:'8',limit:'8'},
  series:[{name:'甲',unit:'影片引用',points}],rows:points.map(p=>({date:p.time,observedBuckets:0}))};
 const chart=renderToStaticMarkup(createElement(MayorShare,{...props,part:'chart'}));
 assert.match(chart,/所選 30 天的影片引用沒有可繪製的觀測值.*其他日期也可能缺少資料/s);
 assert.match(chart,/href="\/mayor\/cities\/taipei\?limit=8&amp;type=tags_video&amp;view=share&amp;from=2026-07-13&amp;to=2026-10-10"/);
 assert.match(chart,/試查前一期 · 30 天全未查.*2026-08-12 至 2026-09-10/s);
 assert.doesNotMatch(chart,/role="img"|最新有值|查看已有的原始量|offset=|today=|bg-brand-700/);
 const people=renderToStaticMarkup(createElement(MayorShare,{...props,part:'candidates'}));
 // The keyword trend stays a button; the empty last day is folded and says it has no value.
 const [list,folded]=people.split('</ul>');
 assert.match(list!,/本期無觀測值.*關鍵字趨勢/s);
 assert.doesNotMatch(list!,/每日觀測|\/days\//);
 assert.match(folded!,/<details[^>]*><summary[^>]*>2026-10-10 每日觀測（本期無觀測值）.*\/people\/%E7%94%B2\/days\/2026-10-10\?type=tags_video"[^>]*>甲</s);
 assert.doesNotMatch(folded!,/<details[^>]* open/);
 assert.doesNotMatch(people,/<article|0\.0%|—/);
});

test('a checked 56-day miss leads with 30 untouched dates, then the four new dates in the 90-day expansion',()=>{
 const points=Array.from({length:30},(_,i)=>({time:new Date(Date.UTC(2026,8,11+i)).toISOString().slice(0,10),value:null}));
 const search={from:'2026-09-11',to:'2026-10-10',days:'7',today:'1',offset:'10',limit:'8',type:'tags_video'};
 const props={city:'taipei',view:'share' as const,part:'chart' as const,search,series:[{name:'甲',unit:'影片引用',points}]};
 const check={from:'2026-07-17',to:'2026-09-10'};
 const html=renderToStaticMarkup(createElement(MayorShare,{...props,checked:{...check,note:'已核對 56 天，七日趨勢有值 0 筆。',empty:true}}));
 const nav=html.match(/<nav aria-label="改查其他期間".*?<\/nav>/s)![0];
 const links=[...nav.matchAll(/href="([^"]+)"/g)].map(m=>new URL(m[1].replaceAll('&amp;','&'),'https://example.test'));
 assert.deepEqual(links.map(l=>l.pathname),['/mayor/cities/taipei','/mayor/cities/taipei']);
 assert.deepEqual(links.map(l=>Object.fromEntries(l.searchParams)),[
  {type:'tags_video',view:'share',limit:'8',from:'2026-06-17',to:'2026-07-16'},
  {type:'tags_video',view:'share',limit:'8',from:'2026-07-13',to:'2026-10-10'},
 ]);
 assert.match(html,/font-medium">已核對 56 天.*<details[^>]*><summary[^>]*>試查其他期間（未確認有資料）.*試查更早期間 · 30 天全未查.*試查 90 天 · 含未查日期 4 天/s);
 assert.doesNotMatch(html,/重新查詢|有七日趨勢值|bg-brand-700|尚未確認其他期間|<details[^>]* open/);
 const form=renderToStaticMarkup(createElement(MayorSwitcher,{...props,from:search.from,to:search.to}));
 assert.match(form,/自訂日期範圍.*name="type" value="tags_video".*name="view" value="share".*value="2026-09-11".*value="2026-10-10"/s);
 for(const evidence of [undefined,'甲 0 影片引用']){
  const note=evidence?'已核對，1 天有值。':'查詢逾時，無法確認。';
  const result=renderToStaticMarkup(createElement(MayorShare,{...props,checked:{...check,note,evidence}}));
  assert.match(result,/from=2026-07-17&amp;to=2026-09-10.*試查更早期間.*試查 90 天/s);
  assert.ok(result.indexOf(evidence??'重新查詢')>result.indexOf(note));
  assert.equal(result.match(/<a [^>]*bg-brand-700/g)?.length??0,evidence?1:0);
  assert.equal(result.includes('尚未確認其他期間有資料。'),!evidence);
  assert.doesNotMatch(result.slice(result.indexOf('<nav aria-label="改查其他期間"')),/bg-brand-700/);
  assert.doesNotMatch(result,/七日趨勢有值 0 筆/);
 }
});

test('the unchecked counts follow the actual date boundaries across leap day and custom periods',()=>{
 const points=Array.from({length:35},(_,i)=>({time:new Date(Date.UTC(2024,2,1+i)).toISOString().slice(0,10),value:null}));
 const html=renderToStaticMarkup(createElement(MayorShare,{city:'taipei',part:'chart',view:'raw',search:{view:'share'},
  series:[{name:'甲',unit:'重要度',points}],checked:{from:'2024-01-31',to:'2024-02-29',empty:true,note:'已核對 30 天。'}}));
 assert.match(html,/type=tags_result&amp;from=2023-12-27&amp;to=2024-01-30.*35 天全未查.*試查 90 天 · 含未查日期 25 天/s);
 assert.doesNotMatch(html,/view=share/);
});

test('a single city day can move in both directions across leap day without losing the metric or share mode',()=>{
 const html=renderToStaticMarkup(createElement(MayorSwitcher,{city:'taipei',view:'share',from:'2024-03-01',to:'2024-03-01',
  search:{type:'tags_result',from:'2024-03-01',to:'2024-03-01'}}));
 assert.match(html,/切換縣市觀測日期.*href="\/mayor\/cities\/taipei\?type=tags_result&amp;from=2024-02-29&amp;to=2024-02-29&amp;view=share".*前一日 2024-02-29.*後一日 2024-03-02/s);
});

test('a real zero in an incomplete candidate list offers raw observations instead of empty-period navigation',()=>{
 const chart=renderToStaticMarkup(createElement(MayorShare,{city:'taipei',view:'share',search:{},part:'chart',
  series:[series('甲',[0]),series('乙',[null])]}));
 assert.match(chart,/查看已有的原始量/);
 assert.doesNotMatch(chart,/改查其他期間|沒有可繪製的觀測值/);
});

test('the longest city period offers a previous period and labels the shorter comparison window',()=>{
 const points=Array.from({length:366},(_,i)=>({time:new Date(Date.UTC(2025,9,10+i)).toISOString().slice(0,10),value:null}));
 const props={city:'taipei',view:'raw' as const,search:{days:'366',type:'tags_views'},series:[{name:'甲',unit:'觀看引用',points}]};
 const chart=renderToStaticMarkup(createElement(MayorShare,{...props,part:'chart'}));
 assert.match(chart,/試查前一期 · 366 天全未查.*2024-10-09 至 2025-10-09/s);
 assert.doesNotMatch(chart,/改查截至/);
 const people=renderToStaticMarkup(createElement(MayorShare,{...props,part:'candidates'}));
 assert.match(people,/tags\/compare\?[^"]*from=2026-07-13&amp;to=2026-10-10".*末 90 天關鍵字趨勢/s);
 assert.doesNotMatch(people,/days=366/);
});

test('wide screens link the other cities of the same region directly, keeping the period, metric and share mode',()=>{
 const html=(city:string)=>renderToStaticMarkup(createElement(MayorSwitcher,{city,view:'share',search:{type:'tags_video',days:'60'}}));
 const near=(city:string)=>html(city).match(/<nav aria-label="同區縣市"[^>]*max-sm:hidden peer-open:hidden[^>]*>(.*?)<\/nav>/s)![1]!;
 assert.deepEqual([...near('hualien').matchAll(/<a [^>]*href="([^"]+)"[^>]*>([^<]+)</g)].map(m=>[m[1],m[2]]),[['/mayor/cities/taitung?type=tags_video&amp;days=60&amp;view=share','台東縣']]);
 assert.equal(near('taipei').match(/<a /g)?.length,6);assert.doesNotMatch(near('taipei'),/台北市|台中市/);
 const ranged=renderToStaticMarkup(createElement(MayorSwitcher,{city:'taitung',view:'raw',search:{from:'2026-09-01',to:'2026-09-30',today:'2'}}));
 assert.match(ranged,/aria-label="同區縣市".*href="\/mayor\/cities\/hualien\?from=2026-09-01&amp;to=2026-09-30&amp;today=2"/s);assert.doesNotMatch(ranged,/view=/);
 // The full list of 22 stays one press away.
 assert.equal(html('taipei').match(/<details[^>]*>.*?<\/details>/s)![0].match(/<a /g)?.length,22);
});
