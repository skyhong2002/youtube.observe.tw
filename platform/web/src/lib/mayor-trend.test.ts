import assert from 'node:assert/strict';
import test from 'node:test';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {MayorShare,mayorCoverage,mayorShares} from '../components/MayorShare';
import {baselineIndex,changeLimits,changeText,codePositions,latestIndex,mayorTrendOption,niceAxis,readings,sharedDays,trendAxis,type TrendSeries} from '../components/mayor-trend';
import {init} from './echarts';

const day=(i:number)=>new Date(Date.UTC(2026,8,11+i)).toISOString().slice(0,10);
const names=['甲一','乙二','丙三','丁四','戊五','己六'],colors=['#2563eb','#16a34a','#7c3aed','#e11d48','#b45309','#64748b'];
/** Synthetic rolling sums shaped like the API's series: six people whose lines cross. */
const build=(days:number,value=(k:number,i:number):number|null=>Math.round(45+9*k+12*Math.sin(i/4+k)+8*Math.sin(i/2+k)),people=names)=>{
 const api=people.map((name,k)=>({name,unit:'觀看引用',points:Array.from({length:days},(_,i)=>({time:day(i),value:value(k,i)}))})),shares=mayorShares(api);
 const dates=Array.from({length:days},(_,i)=>day(i));
 return {api,dates,series:api.map((s,k):TrendSeries=>({name:s.name,color:colors[k%6]!,raw:s.points,share:shares[k]!.points}))};
};
const complete=(dates:string[])=>mayorCoverage(dates.map(date=>({date,observedBuckets:28})),dates);
const theme={muted:'#52525b',line:'#e4e4e7',panel:'#ffffff',fg:'#171717',fontFamily:'sans-serif'};
const optionFor=(data:ReturnType<typeof build>,extra:Partial<Parameters<typeof mayorTrendOption>[0]>={})=>mayorTrendOption({series:data.series,dates:data.dates,coverage:complete(data.dates),
 view:'share',unit:'觀看引用',full:false,selected:data.dates.length-1,baseline:null,focus:null,width:324,hover:true,theme,...extra});
const render=(props:Partial<Parameters<typeof MayorShare>[0]>&{series:Parameters<typeof MayorShare>[0]['series']})=>renderToStaticMarkup(createElement(MayorShare,{city:'taipei',view:'share',search:{},part:'chart',...props}));

test('axes start at zero, end on a round tick above the data and never pass 100%',()=>{
 for(const [top,max,interval] of [[25.6,30,10],[26,30,10],[102,120,50],[47,50,10],[3,3,1]] as const){
  const axis=niceAxis(top,{cap:100000});
  assert.ok(axis.max>=top&&axis.max%axis.interval===0,`${top}: ${JSON.stringify(axis)}`);
  if(top!==102)assert.deepEqual(axis,{max,interval});
 }
 assert.deepEqual(niceAxis(97,{cap:100}),{max:100,interval:20});
 assert.deepEqual(niceAxis(100,{cap:100}),{max:100,interval:20});
 // Counts never get fractional ticks; an all-zero period still has a drawable axis.
 assert.equal(niceAxis(1,{integer:true}).interval,1);
 assert.ok(niceAxis(0).max>0);assert.ok(niceAxis(0,{cap:100}).max>0);
 const {series}=build(30),top=Math.max(...series.flatMap(s=>s.share.map(p=>p.value!)));
 const fitted=trendAxis(series,'share',false);
 // The same lines used about a quarter of the old fixed 0–100% plot.
 assert.ok(top/100<.3);assert.ok(top/fitted.max>.7,`${top} of ${fitted.max}`);
 assert.deepEqual(trendAxis(series,'share',true),{max:100,interval:20});
});

test('every line carries its own code on its own date, including short, long and seven-person periods',()=>{
 for(const lines of [2,6,7])for(const days of [1,3,5,7,10,30,90,366]){
  const points=Array.from({length:days},(_,i)=>({time:day(i),value:i})),spots=Array.from({length:lines},(_,k)=>codePositions(points,k,lines,2));
  assert.ok(spots.every(s=>s.length>0));
  const keys=spots.flat().map(p=>`${p.index}/${p.shift}`);
  assert.equal(new Set(keys).size,keys.length,`${lines} lines, ${days} days: ${keys}`);
  assert.ok(spots.flat().every(p=>p.index>=0&&p.index<days));
 }
 const gap=Array.from({length:12},(_,i)=>({time:day(i),value:i===11?5:null}));
 assert.deepEqual(codePositions(gap,0,6),[{index:11,shift:0}]);
 assert.deepEqual(codePositions(gap.slice(0,3),0,6),[]);
});

test('the comparison day defaults to a separate seven-day window and never to the selected day',()=>{
 const {dates}=build(30);
 assert.equal(baselineIndex(dates,29),22);assert.equal(baselineIndex(dates,3),0);assert.equal(baselineIndex(dates,0),null);
 assert.equal(baselineIndex(dates,29,dates[4]),4);assert.equal(baselineIndex(dates,4,dates[4]),null);
 // A choice left over from another period falls back to the default.
 assert.equal(baselineIndex(dates,29,'2020-01-01'),22);
 assert.deepEqual([sharedDays('2026-10-10','2026-10-03'),sharedDays('2026-10-10','2026-10-09'),sharedDays('2026-10-03','2026-10-10')],[0,6,0]);
});

test('readings keep raw values, zeros and gaps; a change needs both dates',()=>{
 const {series}=build(9,(k,i)=>i===1&&k===1?null:i===0?0:k===0?10:30,['甲','乙']);
 const now=readings(series,'share',8,2);
 assert.deepEqual(now.map(r=>[r.code,r.raw,r.share,r.change]),[['A',10,25,0],['B',30,75,0]]);
 const gap=readings(series,'share',1,0);
 assert.deepEqual(gap.map(r=>[r.raw,r.share,r.change]),[[10,null,null],[null,null,null]]);
 assert.deepEqual(readings(series,'raw',1,0).map(r=>r.change),[10,null]);
 // A recorded zero is a value, not a gap; the first date wins a tie for the peak.
 assert.deepEqual(readings(series,'raw',0,null).map(r=>[r.raw,r.change,r.peak?.index]),[[0,null,1],[0,null,2]]);
 assert.equal(latestIndex(build(3,(_,i)=>i===2?null:1).series,'raw'),1);
 assert.equal(latestIndex(build(3,()=>null).series,'raw'),-1);
 assert.deepEqual([changeText(null,'share'),changeText(2.14,'share'),changeText(-2.14,'share'),changeText(.01,'share'),changeText(-12000,'raw'),changeText(0,'raw')],['—','+2.1','−2.1','0.0','−1.2 萬','0']);
});

test('change limits name overlap, incomplete sources and still-accumulating dates',()=>{
 const at=(date:string,observedBuckets:number|null,pendingBuckets=0)=>mayorCoverage([{date,observedBuckets,pendingBuckets}],[date])[0]!;
 assert.deepEqual(changeLimits(at('2026-10-10',28),at('2026-10-03',28)),[]);
 assert.match(changeLimits(at('2026-10-10',28),at('2026-10-08',28)).join(),/5 天重疊/);
 assert.match(changeLimits(at('2026-10-10',20),at('2026-10-03',28)).join(),/未完整/);
 assert.match(changeLimits(at('2026-10-10',28),at('2026-10-03',null)).join(),/涵蓋未知/);
 assert.match(changeLimits(at('2026-10-10',28,3),at('2026-10-03',28)).join(),/仍在累積/);
});

test('the drawn chart names six lines without colour, marks both dates and maps a tap to its date',()=>{
 const data=build(30);
 for(const width of [260,324,740])for(const view of ['raw','share'] as const){
  const chart=init(null,undefined,{renderer:'svg',ssr:true,width,height:288});
  // An undisposed chart keeps its timer, and so the whole test process, alive after a failure.
  try{
  chart.setOption(optionFor(data,{width,view,baseline:22}) as Parameters<typeof chart.setOption>[0]);
  const svg=chart.renderToSVGString(),texts=[...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map(m=>m[1]!);
  for(const code of 'ABCDEF')assert.ok(texts.includes(code),`${view} ${width}: ${code} in ${texts}`);
  assert.ok(texts.includes('選定')&&texts.includes('比較'));assert.ok(texts.includes(view==='share'?'30%':'0'));
  assert.ok(!/NaN|undefined/.test(svg));
  // Codes never cover one another at any width.
  const spots=data.series.flatMap((s,k)=>codePositions(s[view],k,6,Math.floor((width-76)/420)).map(p=>chart.convertToPixel({gridIndex:0},[data.dates[p.index]!,s[view][p.index]!.value!]) as number[]));
  spots.forEach((a,i)=>spots.slice(i+1).forEach(b=>assert.ok(Math.hypot(a[0]!-b[0]!,a[1]!-b[1]!)>=17)));
  for(const i of [0,13,29]){
   const x=chart.convertToPixel({xAxisIndex:0},data.dates[i]!) as unknown as number;
   assert.ok(Math.abs((chart.convertFromPixel({xAxisIndex:0},x) as unknown as number)-i)<.5);
  }
  }finally{chart.dispose();}
 }
});

test('highlighting dims the other lines; incomplete dates stay dashed and hollow; gaps stay gaps',()=>{
 const data=build(10,(k,i)=>i===4?null:10+k),coverage=mayorCoverage(data.dates.map((date,i)=>({date,observedBuckets:i===7?20:28})),data.dates);
 const {series}=optionFor(data,{coverage,focus:'乙二',view:'raw'});
 const lines=(series as unknown as {name?:string;lineStyle:{opacity:number;width:number;type?:string};data:unknown[]}[]).filter(s=>s.name);
 assert.ok(lines.filter(s=>s.name==='乙二').every(s=>s.lineStyle.opacity===1&&s.lineStyle.width===3));
 assert.ok(lines.filter(s=>s.name!=='乙二').every(s=>s.lineStyle.opacity<.5));
 const dashed=lines.find(s=>s.name==='甲一'&&s.lineStyle.type==='dashed')!;
 assert.equal((dashed.data[7] as {itemStyle:{color:string}}).itemStyle.color,theme.panel);
 assert.ok(lines.every(s=>s.data[4]===null));
});

test('the tooltip gives both raw value and share with the date coverage, whatever part is hit',()=>{
 const data=build(30),option=optionFor(data,{view:'share'}),text=option.tooltip.formatter([{axisValue:data.dates[3],dataIndex:0}]);
 assert.match(text,new RegExp(`^${data.dates[3]}　來源涵蓋 28/28`));
 assert.equal(text.split('\n').length,7);
 assert.ok(text.includes(`A 甲一：${data.series[0]!.share[3]!.value!.toFixed(1)}%（${data.series[0]!.raw[3]!.value}）`));
});

test('server markup lists all six people with units, exact values and named controls before any script runs',()=>{
 const {api,dates}=build(30,(k,i)=>1234560+k*1000+i),rows=dates.map(date=>({date,observedBuckets:28}));
 const share=render({series:api,rows}),raw=render({series:api,rows,view:'raw'});
 for(const html of [share,raw]){
  names.forEach((name,k)=>assert.match(html,new RegExp(`aria-pressed="false" aria-label="突顯 ${'ABCDEF'[k]} ${name}"`)));
  assert.match(html,/1,234,589/);assert.match(html,/當日加前 6 日/);assert.match(html,/不是候選人號次/);assert.match(html,/不是支持度或民調/);
  assert.match(html,/較 10-03/);assert.match(html,/自動 · 2026-10-03/);assert.match(html,/<noscript>.*觀測資料.*<\/noscript>/s);
  assert.match(html,/aria-label="選定後一日" disabled=""/);assert.match(html,/<option value="2026-10-10" selected="">/);
 }
 assert.match(raw,/單位：次.*不是當日新增觀看/);assert.doesNotMatch(raw,/縱軸範圍/);
 assert.match(share,/占比＝個人合計 ÷ 名單 6 人同日合計/);assert.match(share,/aria-label="縱軸範圍".*0–20%.*0–100%/s);assert.match(share,/百分點/);
});

test('missing share dates explain themselves and keep the raw numbers visible',()=>{
 const {api}=build(3,(k,i)=>k===1&&i<2?null:i===2?null:5,['甲','乙']);
 const html=render({series:[{...api[0]!},{...api[1]!,points:api[1]!.points.map((p,i)=>i===0?{...p,value:5}:p)}]});
 // Only the first date has both people: it is selected; the other dates are marked, not filled.
 assert.match(html,/<option value="2026-09-11" selected="">/);
 assert.match(html,/2026-09-12（無法計算）/);assert.match(html,/50\.0%/);
 assert.match(html,/前後變化/);
});
