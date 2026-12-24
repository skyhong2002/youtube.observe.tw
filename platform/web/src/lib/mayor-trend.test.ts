import assert from 'node:assert/strict';
import test from 'node:test';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {MayorShare,mayorCoverage,mayorShares} from '../components/MayorShare';
import {selectedDay} from '../components/mayor-selected-day';
import {baselineIndex,cardDay,changeLimits,changeText,codePositions,latestIndex,mayorTrendOption,niceAxis,readings,selectedPoints,sharedDays,trendAxis,type TrendSeries,nextPeakDay} from '../components/mayor-trend';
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
 view:'share',unit:'觀看引用',full:false,selected:data.dates.length-1,baseline:null,focus:null,width:324,height:253,hover:true,theme,...extra});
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
 const tied=readings([{...series[0]!,raw:[73,40,73].map(value=>({...series[0]!.raw[0]!,value}))}],'raw',0,null)[0]!.peak!;
 assert.deepEqual([tied.index,tied.days,nextPeakDay(tied,0),nextPeakDay(tied,2)],[0,[0,2],2,0]);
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

const svgLabels=(svg:string)=>[...svg.matchAll(/<text [^>]*transform="translate\(([-.\d]+) ([-.\d]+)\)"[^>]*>([^<]+)<\/text>/g)]
 .map(([,x,y,text])=>({x:Number(x),y:Number(y),text}));

test('the drawn chart names six lines without colour, marks both dates and maps a tap to its date',()=>{
 const data=build(30);
 // Exercise the shortest phone plot, a typical phone, a tablet and desktop.
 for(const [width,height] of [[254,192],[324,253],[324,304],[740,448]] as const)for(const view of ['raw','share'] as const){
  const chart=init(null,undefined,{renderer:'svg',ssr:true,width,height});
  // An undisposed chart keeps its timer, and so the whole test process, alive after a failure.
  try{
  chart.setOption(optionFor(data,{width,height,view,baseline:22}) as Parameters<typeof chart.setOption>[0]);
  const svg=chart.renderToSVGString(),texts=[...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map(m=>m[1]!);
  for(const code of 'ABCDEF')assert.ok(texts.includes(code),`${view} ${width}: ${code} in ${texts}`);
  assert.ok(texts.includes('選定 '+data.dates[29]!.slice(5))&&texts.includes('比較 '+data.dates[22]!.slice(5)),`${texts}`);
  assert.ok(texts.includes(data.dates[29]!.slice(5)),`${width}: the last date is on the axis`);assert.ok(texts.includes(view==='share'?'30%':'0'));
  assert.ok(!/NaN|undefined/.test(svg));
  // Check actual rendered letters, not just their preferred slots. Leaders
  // can move a badge away from a crossing or the two vertical guides.
  const spots=svgLabels(svg).filter(p=>/^[A-F]$/.test(p.text));
  assert.equal(spots.length,6);
  for(const [i,a] of spots.entries()){
   for(const b of spots.slice(i+1))assert.ok(Math.hypot(a.x-b.x,a.y-b.y)>=19);
   for(const index of [22,29]){
    const x=chart.convertToPixel({xAxisIndex:0},data.dates[index]!) as unknown as number;
    assert.ok(Math.abs(a.x-x)>=12,`${width} ${view} ${a.text} on guide ${index}`);
   }
   for(const s of data.series)for(const p of s[view]){
    const [x,y]=chart.convertToPixel({gridIndex:0},[p.time,p.value!]) as number[];
    assert.ok(Math.hypot(a.x-x,a.y-y)>=10,`${width} ${view} ${a.text} covers ${s.name} ${p.time}`);
   }
  }
  for(const i of [0,13,29]){
   const x=chart.convertToPixel({xAxisIndex:0},data.dates[i]!) as unknown as number;
   assert.ok(Math.abs((chart.convertFromPixel({xAxisIndex:0},x) as unknown as number)-i)<.5);
  }
  }finally{chart.dispose();}
 }
});

test('close guides keep both labels in chronological order, including the last two dates',()=>{
 for(const [width,height,days] of [[254,192,30],[324,253,366],[670,448,30],[670,448,7]]){
  const chart=init(null,undefined,{renderer:'svg',ssr:true,width,height}),data=build(days);
  try{
   for(const [baseline,selected] of [[0,1],[days-1,days-2]]){
    chart.setOption(optionFor(data,{width,height,baseline,selected}) as Parameters<typeof chart.setOption>[0],true);
    const rendered=svgLabels(chart.renderToSVGString());
    const labels=rendered.filter(p=>/^(比較|選定) /.test(p.text)).sort((a,b)=>a.x-b.x);
    for(const i of [baseline,selected]){
     const x=chart.convertToPixel({xAxisIndex:0},data.dates[i]!) as unknown as number;
     for(const badge of rendered.filter(l=>/^[A-F]$/.test(l.text)))assert.ok(Math.abs(badge.x-x)>=12,`${days}d ${badge.text} covers guide ${i}`);
    }
    assert.deepEqual(labels.map(l=>l.text),(baseline<selected?[['比較',baseline],['選定',selected]] as const:[['選定',selected],['比較',baseline]] as const).map(([word,i])=>`${word} ${data.dates[i]!.slice(5)}`));
    // Each label is about 60 px wide: both stay whole and apart.
    assert.ok(labels[0].x>=30&&labels[1].x<=width-30&&labels[1].x-labels[0].x>=62);
   }
  }finally{chart.dispose();}
 }
});

test('exact ties share a diamond and list the codes, including zero but excluding gaps and rounded lookalikes',()=>{
 const data=build(30,k=>[0,1,0,null,1,2][k]);
 assert.deepEqual(selectedPoints(data.series,'raw',29),[{value:0,members:[0,2]},{value:1,members:[1,4]},{value:2,members:[5]}]);
 assert.deepEqual(selectedPoints(data.series,'share',29),[]);
 const option=optionFor(data,{view:'raw',focus:names[2]});
 const ties=option.series.filter(s=>'symbol' in s&&s.symbol==='diamond');
 assert.equal(ties.length,2);
 assert.deepEqual(ties.map(t=>t.data),[[[day(29),0]],[[day(29),1]]]);
 assert.ok('itemStyle' in ties[0]&&ties[0].itemStyle.color===colors[2]);
 const html=render({view:'raw',series:data.api});
 assert.match(html,/role="status".*選定日同值人選代號 A、C；B、E.*data-mayor-values.*◆.*同值 A、C；B、E.*<caption.*同值 A、C；B、E/s);
 const six=build(30,()=>0);
 assert.match(render({series:six.api}),/同值 A、B、C、D、E、F/);
 assert.doesNotMatch(render({series:build(30,k=>10000+k).api}),/同值/);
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

test('a comparison closer than seven days names the shared days in its own column and on phones',()=>{
 const near=(days:number)=>{const {api,dates}=build(days,(k,i)=>100+k*10+i);return render({series:api,rows:dates.map(date=>({date,observedBuckets:28}))});};
 const close=near(4);assert.match(close,/<th[^>]*>較 \d\d-\d\d.*?重疊 4 天<\/span><\/th>/);assert.match(close,/，較 \d\d-\d\d（重疊 4 天）/);
 assert.doesNotMatch(near(30),/重疊 \d 天/);
});

test('missing share dates explain themselves and keep the raw numbers visible',()=>{
 const {api}=build(3,(k,i)=>k===1&&i<2?null:i===2?null:5,['甲','乙']);
 const html=render({series:[{...api[0]!},{...api[1]!,points:api[1]!.points.map((p,i)=>i===0?{...p,value:5}:p)}]});
 // Only the first date has both people: it is selected; the other dates are marked, not filled.
 assert.match(html,/<option value="2026-09-11" selected="">/);
 assert.match(html,/2026-09-12（無法計算）/);assert.match(html,/50\.0%/);
 assert.match(html,/前後變化/);
});


test('the cards read the chart date, or the date the chart opens on, and name how current it is',()=>{
 // Day 3 has raw values but one person missing (no share); day 4 has nothing.
 const {dates,series}=build(5,(k,i)=>i===4||(i===3&&k===1)?null:10+i,['甲','乙']);
 assert.deepEqual(cardDay(dates,series,'raw'),{index:3,newest:3,linked:false,standing:'本期最新'});
 assert.deepEqual(cardDay(dates,series,'share'),{index:2,newest:3,linked:false,standing:'本期最新可算占比日'});
 for(const view of ['raw','share'] as const)assert.equal(cardDay(dates,series,view).index,latestIndex(series,view));
 assert.deepEqual(cardDay(dates,series,'raw',dates[1]),{index:1,newest:3,linked:true,standing:'選定日'});
 // A day without observations stays selected and empty instead of borrowing another day's numbers.
 assert.deepEqual(cardDay(dates,series,'raw',dates[4]),{index:4,newest:3,linked:true,standing:'選定日'});
 // A date from another period is ignored.
 assert.equal(cardDay(dates,series,'raw','2020-01-01').linked,false);
 // No date has every person: raw values remain readable without a share.
 assert.equal(cardDay(dates,build(5,(k)=>k?null:7,['甲','乙']).series,'share').index,4);
});

test('the shared date notifies its readers once per change and clears when the chart leaves',()=>{
 let calls=0;const stop=selectedDay.subscribe(()=>{calls++;});
 try{
  selectedDay.set('2026-09-15');selectedDay.set('2026-09-15');assert.deepEqual([calls,selectedDay.get()],[1,'2026-09-15']);
  selectedDay.set(undefined);assert.deepEqual([calls,selectedDay.get()],[2,undefined]);
 }finally{stop();selectedDay.set(undefined);}
 selectedDay.set('2026-09-16');selectedDay.set(undefined);assert.equal(calls,2);
});

test('phones get every exact value for the selected date beside the chart, gaps included',()=>{
 const people=['甲一','很長的候選人姓名與族名·Longname','丙三','丁四','戊五','己六'];
 const {api,dates}=build(30,(k,i)=>k===2&&i===29?null:1234560+k*1000+i,people),rows=dates.map(date=>({date,observedBuckets:28}));
 const html=render({series:api,rows,view:'raw'}),grid=html.match(/data-mayor-values="true">(.*?)<\/div><\/div>/s)![1]!;
 const cells=[...grid.matchAll(/<button.*?<\/button>/gs)].map(m=>m[0].replace(/<[^>]*>/g,''));
 assert.equal(cells.length,6);assert.match(grid,/2026-10-10 觀看引用（占比）/);
 people.forEach((name,k)=>assert.ok(cells[k]!.includes(name)&&cells[k]!.includes('ABCDEF'[k]!),cells[k]));
 assert.ok(cells[1]!.includes('1,235,589'));
 // One missing person: that value is a gap and nobody has a share, while other raw values stay.
 assert.match(cells[2]!,/丙三—（—）較 10-03 —最高 123\.66 萬（10-09）$/);assert.match(cells[0]!,/1,234,589（—）較 10-03 \+7最高 123\.46 萬（10-10）$/);
 // The date control, the chart and the values are neighbours, in that order.
 const order=['aria-label="選定後一日"','>比較日','role="img"','data-mayor-values','<table'].map(mark=>html.indexOf(mark));
 assert.ok(order.every((at,i)=>at>=0&&(i===0||at>order[i-1]!)),String(order));
});

test('every candidate card states its own date and line code',()=>{
 const {api,dates}=build(30),rows=dates.map((date,i)=>({date,observedBuckets:i===29?20:28})),html=render({series:api,rows,part:'candidates'});
 const cards=[...html.matchAll(/<article.*?<\/article>/gs)].map(m=>m[0]);
 assert.equal(cards.length,6);
 cards.forEach((card,k)=>{
  assert.match(card,/資料日 2026-10-10（本期最新）/);assert.match(card,new RegExp(`圖上代號 ${'ABCDEF'[k]}<`));
  assert.match(card,/觀看引用占比（未完整）/);assert.ok(card.includes(`>${api[k]!.points[29]!.value}</strong>`));
 });
 assert.doesNotMatch(html,/本期最新為/);
 // Opening on an older comparable date says so, and names the newest date.
 const gap=render({part:'candidates',rows,series:api.map((s,k)=>({...s,points:s.points.map((p,i)=>i===29&&k===0?{...p,value:null}:p)}))});
 assert.match(gap,/本期最新可算占比日 2026-10-09 人選占比/);assert.match(gap,/本期最新為 2026-10-10。/);
});
