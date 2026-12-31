import assert from 'node:assert/strict';
import test from 'node:test';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {init} from './echarts';
import {SeriesCompareChart,comparisonOption} from '../components/SeriesCompareChart';
import {shareSeries,compareOnOneAxis,reportComparisons} from './series-compare';

const series = ['泛藍', '泛白', '泛綠', '泛紅'].map(name => ({name, unit: '最高線上人數總合／日', points: [{time: '2026-12-12', value: 12}]}));

test('daily trend puts only the text switch beside its heading, outside the plot', () => {
  const html = renderToStaticMarkup(createElement(SeriesCompareChart, {series, label: '陣營政黨', heading: '每日趨勢'}));
  const caption = html.match(/<figcaption[^>]*>(.*?)<\/figcaption>/)?.[1] ?? '';
  assert.match(caption, /<h2[^>]*>每日趨勢<\/h2>/);
  assert.match(caption, /aria-pressed="true"[^>]*>數值<\/button>/);
  assert.match(caption, /aria-pressed="false"[^>]*>比例<\/button>/);
  assert.doesNotMatch(html,/分圖|選擇比較項目|4 \/ 4/);
  assert.match(html,/<fieldset[^>]*sr-only focus-within:not-sr-only.*比較曲線/);
  assert.equal(html.match(/type="checkbox"/g)?.length,4);
  assert.doesNotMatch(caption, /<svg|<input|role="img"/);
  assert.match(html, /<\/figcaption>.*role="img"/);
});

test('importance scores can be compared but have no share, empty reports have no switch', () => {
  const comparison = renderToStaticMarkup(createElement(SeriesCompareChart, {series:series.map(s=>({...s,unit:'重要度'})), label: '用詞走勢圖', heading:'趨勢比較'}));
  assert.match(comparison, /role="img"/);
  assert.doesNotMatch(comparison, /圖表顯示方式|>分圖<|>比例</);
  const empty = renderToStaticMarkup(createElement(SeriesCompareChart, {series: [], label: '陣營政黨', heading: '每日趨勢'}));
  assert.match(empty, /每日趨勢.*尚無有效觀測值/);
  assert.doesNotMatch(empty, /<button/);
});

test('shareSeries divides each value by the visible total per date', () => {
  assert.deepEqual(shareSeries([[30, 10], [70, 30]]), [[30, 25], [70, 75]]);
});

test('shareSeries leaves a date blank when any visible series is missing or the total is zero', () => {
  assert.deepEqual(shareSeries([[1, null, 0], [3, 5, 0]]), [[25, null, null], [75, null, null]]);
});

test('shareSeries renormalises over visible series only', () => {
  assert.deepEqual(shareSeries([[20], [30], [null]], [true, true, false]), [[40], [60], [null]]);
});

const theme={muted:'#71717a',line:'#e4e4e7',accent:'#cc0000',panel:'#fff',color:'#18181b',fontFamily:'sans-serif'};
const base={label:'跨年',theme,width:324,dark:true,ratio:false,selected:{}};
test('keyword charts retain camp colours and show the same day for each selected line',()=>{
 const source=series.map((s,i)=>({...s,name:s.name+'／跨年／演唱會',points:[{time:'2026-12-31',value:i+1}]}));
 for(const path of ['/keywords/test/groups/trends','/keywords/test/live/trends']){
  const [chart]=reportComparisons(path,source);
  assert.deepEqual(chart.series.map(s=>s.name),series.map(s=>s.name));
  const option=comparisonOption({...base,series:chart.series});
  assert.equal(option.series[2].itemStyle.color,'#008300');
  assert.equal(option.tooltip.formatter([{dataIndex:0}]),'2026-12-31\n泛藍：1\n泛白：2\n泛綠：3\n泛紅：4');
  const share=comparisonOption({...base,series:chart.series,ratio:true,selected:{泛白:false,泛紅:false}});
  assert.equal(share.tooltip.formatter([{dataIndex:0}]),'2026-12-31\n泛藍：25.0%（1）\n泛綠：75.0%（3）');
  assert.deepEqual(share.series.map(s=>s.data),[[25],[null],[75],[null]]);
  const graph=init(null,undefined,{renderer:'svg',ssr:true,width:324,height:360});
  try{
   graph.setOption(option);
   assert.match(graph.renderToSVGString(),/>泛藍<\/text>/);
   graph.setOption(share,true);
   assert.match(graph.renderToSVGString(),/>100%<\/text>/);
  }finally{graph.dispose();}
 }
});

test('group live compares the camps within each term, preserving separators inside terms',()=>{
 const terms=['跨年／演唱會','元旦'];
 const source=series.flatMap(s=>terms.map(term=>({...s,name:s.name+'／'+term})));
 const charts=reportComparisons('/groups/holiday/live',source);
 assert.deepEqual(charts.map(c=>c.heading),terms);
 for(const chart of charts)assert.deepEqual(chart.series.map(s=>s.name),series.map(s=>s.name));
 assert.deepEqual(reportComparisons('/tags/compare',source)[0].series,source);
});

test('only the hourly matrix aligns different Taipei dates by local time',()=>{
 const days=[10,11].map(day=>({name:'2026-10-'+(day+1),unit:'人次',points:[{time:'2026-10-'+day+'T16:00:00Z',value:day}]}));
 assert.equal(compareOnOneAxis(days),false);
 assert.equal(compareOnOneAxis(days,true),true);
 const chart=comparisonOption({...base,series:days,hourly:true,byDate:true});
 assert.deepEqual(chart.xAxis.data,['00:00']);
 assert.equal(chart.tooltip.formatter([{dataIndex:0}]),'00:00\n2026-10-11：10\n2026-10-12：11');
 days[1].points[0].time='2026-10-11T17:00:00Z';
 assert.equal(compareOnOneAxis(days,true),false);
});

test('all 90 hourly dates share one chart, legend and percentage denominator',()=>{
 const days=Array.from({length:90},(_,i)=>{
  const name=new Date(Date.UTC(2026,0,i+1)).toISOString().slice(0,10);
  return {name,unit:'人次',points:[{time:name+'T00:00:00+08:00',value:1}]};
 });
 const charts=reportComparisons('/live/hours',days);
 assert.equal(charts.length,1);
 assert.equal(compareOnOneAxis(charts[0].series,true),true);
 const chart=comparisonOption({...base,series:charts[0].series,ratio:true,hourly:true,byDate:true});
 assert.equal(chart.series.length,90);
 assert.equal(chart.series[89].data[0],1/90*100);
 assert.equal(new Set(chart.series.map(s=>JSON.stringify([s.itemStyle.color,s.lineStyle.type,s.symbol]))).size,90);
});

test('isolated observations remain visible between gaps on a dense axis in either mode',()=>{
 const lines=series.slice(0,2).map(s=>({...s,points:Array.from({length:90},(_,i)=>({time:String(i),value:i===19?2:null}))}));
 const graph=init(null,undefined,{renderer:'svg',ssr:true,width:324,height:360});
 try{
  for(const ratio of [false,true]){
   const option=comparisonOption({...base,series:lines,ratio});
   graph.setOption({...option,legend:{show:false}},true);
   assert.match(graph.renderToSVGString(),/fill="#3987e5"[^>]*ecmeta_data_index="19"/);
  }
 }finally{graph.dispose();}
});
