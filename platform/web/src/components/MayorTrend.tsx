'use client';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {coverageLabel,coverageTag,type BucketCoverage} from '@/lib/bucket-coverage';
import {compact,count} from '@/lib/format';
import type {View} from '@/lib/mayor-view';
import {reportStyle as ui} from '@/lib/report-styles';
import {mayorDay} from './mayor-dates';
import {selectedDay} from './mayor-selected-day';
import {baselineIndex,changeLimits,changeText,latestIndex,mayorTrendOption,nextPeakDay,percent,RAW_UNITS,readings,selectedPoints,sharedDays,trendAxis,trendCode,type TrendSeries} from './mayor-trend';

const segment='inline-flex rounded-md bg-zinc-100 p-0.5 text-sm dark:bg-zinc-800';
const segmentButton=(on:boolean)=>'rounded px-2.5 py-1 max-sm:min-h-10 '+(on?'bg-white font-medium shadow-sm dark:bg-zinc-700':'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100');
const picker='min-h-11 w-full min-w-0 rounded-md border border-zinc-300 bg-white px-2 text-sm text-zinc-900 tabular-nums dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100';
const step=ui.button+' w-11 shrink-0 px-0 disabled:cursor-default';

/** A line's letter in its colour, the same mark on the chart, the readings and the candidate cards. */
export function CodeBadge({code,color}:{code:string;color:string}){
 return <span aria-hidden="true" className="inline-flex size-5 shrink-0 items-center justify-center rounded-full border-2 text-[11px] font-bold" style={{borderColor:color}}>{code}</span>;
}

/** Every listed candidate on one zero-based chart, read through one selected date. The reading table
 * is the legend: it names each line's code, gives exact values, the change and the peak date, and its
 * buttons highlight a line. Below lg the table cannot fit beside the chart, so the chart is short and
 * the six values sit directly under it: date, lines and values share one phone screen.
 * Values render on the server; the chart, dates and highlight need JS. */
export function MayorTrend({series,dates,coverage,view,unit,label,averaged}:{averaged?:boolean;series:TrendSeries[];dates:string[];coverage:BucketCoverage[];view:View;unit:string;label:string}){
 const [day,setDay]=useState<string>(),[against,setAgainst]=useState(''),[focused,setFocused]=useState<string|null>(null),[full,setFull]=useState(false),[failed,setFailed]=useState(false),[drawn,setDrawn]=useState(false);
 // Choices are kept by date and name, so another city or period falls back instead of pointing at the wrong row.
 const picked=day?dates.indexOf(day):-1,selected=picked>=0?picked:Math.max(0,latestIndex(series,view));
 const automatic=baselineIndex(dates,selected),baseline=baselineIndex(dates,selected,against),chosen=dates.includes(against)?against:'',focus=series.some(s=>s.name===focused)?focused:null;
 const rows=readings(series,view,selected,baseline),raw=view==='raw',fitted=trendAxis(series,view,false),axis=trendAxis(series,view,full);
 const ties=selectedPoints(series,view,selected).filter(p=>p.members.length>1).map(p=>p.members.map(trendCode).join('、')).join('；');
 const tieNote=ties&&<span className="inline-block font-medium text-zinc-900 dark:text-zinc-100"> <span aria-hidden="true">◆</span> 同值 {ties}</span>;
 const here=coverage[selected]!,there=baseline===null?undefined:coverage[baseline],limits=there?changeLimits(here,there):[],overlap=there?sharedDays(here.date,there.date,here.days):0;
 const ref=useRef<HTMLDivElement>(null),draw=useRef<()=>void>(undefined);
 const option=(width:number,hover:boolean)=>{
  const style=getComputedStyle(document.documentElement),token=(name:string)=>style.getPropertyValue(name).trim();
  return mayorTrendOption({series,dates,coverage,view,unit,full,selected,baseline,focus,width,height:ref.current?.clientHeight??0,hover,
   theme:{muted:token('--muted'),line:token('--line'),panel:token('--panel'),fg:token('--foreground'),fontFamily:style.fontFamily}});
 };
 // The candidate cards below read the same date; layout effect, so both change in one paint.
 const reading=dates[selected];
 useLayoutEffect(()=>{selectedDay.set(reading);return()=>selectedDay.set(undefined);},[reading]);
 const latest=useRef({option,dates});
 // One chart instance; data, date, highlight and scale changes only redraw it.
 useEffect(()=>{latest.current={option,dates};draw.current?.();},[JSON.stringify(series),JSON.stringify(coverage),view,unit,full,selected,baseline,focus]);
 useEffect(()=>{let disposed=false,chart:import('@/lib/echarts').ECharts|undefined,resize:ResizeObserver|undefined,observer:MutationObserver|undefined;
  async function load(){const echarts=await import('@/lib/echarts');if(disposed||!ref.current)return;
   chart=echarts.init(ref.current,undefined,{renderer:'svg'});
   // Touch taps pick a date and the table answers; a floating box would only cover the lines.
   const hover=window.matchMedia('(hover: hover)').matches;
   draw.current=()=>chart?.setOption(latest.current.option(ref.current?.clientWidth??0,hover),true);draw.current();setDrawn(true);
   chart.getZr().on('click',event=>{
    const at=chart?.convertFromPixel({xAxisIndex:0},event.offsetX),days=latest.current.dates;
    if(typeof at==='number'&&Number.isFinite(at))setDay(days[Math.max(0,Math.min(days.length-1,Math.round(at)))]);
   });
   resize=new ResizeObserver(()=>{chart?.resize();draw.current?.();});resize.observe(ref.current);
   observer=new MutationObserver(()=>draw.current?.());observer.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
  }
  void load().catch(()=>{if(!disposed)setFailed(true);});return()=>{disposed=true;draw.current=undefined;resize?.disconnect();observer?.disconnect();chart?.dispose();};
 },[]);
 const top=Math.max(0,...rows.map(r=>r.peak?.value??0)),missing=rows.every(r=>r[view]===null);
 const size=here.days??7,from=mayorDay(dates[selected],1-size);
 return <div className="mt-2 space-y-2 lg:space-y-3">
  <div className="space-y-1 text-xs leading-5 text-zinc-600 dark:text-zinc-300">
   <details><summary className="cursor-pointer">計算方式</summary><p>每點是{size===1?'當日':`當日加前 ${size-1} 日`}、四類頻道的{unit}{averaged&&size>1?'日平均':'合計'}。{raw?RAW_UNITS[unit]&&`${RAW_UNITS[unit]}。`:`占比＝個人合計 ÷ 名單 ${series.length} 人同日合計。`}頻道分類可重疊，不是支持度或民調。</p></details>
   {!raw&&fitted.max<100&&<div className="flex flex-wrap items-center gap-2">
    <div className={segment} role="group" aria-label="縱軸範圍">{([[false,`0–${fitted.max}%`],[true,'0–100%']] as const).map(([value,text])=>
     <button type="button" key={text} aria-pressed={full===value} onClick={()=>setFull(value)} className={segmentButton(full===value)}>{text}</button>)}</div>
    <span>{full?'完整比例':`放大 · 本期最高 ${percent(top)}`}<span className="max-sm:sr-only">，從 0 起算</span></span>
   </div>}
  </div>
  <div className="gap-x-4 gap-y-2 max-lg:flex max-lg:flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_25rem] lg:grid-rows-[auto_1fr]">
   <div className="min-w-0 space-y-2 lg:col-start-2">
    <div className="flex min-w-0 items-end gap-1">
     <button type="button" className={step} aria-label="選定前一日" disabled={selected===0} onClick={()=>setDay(dates[selected-1])}>‹</button>
     <label className={ui.label+' flex-1'}>選定日
      <select className={picker} value={dates[selected]} onChange={event=>setDay(event.target.value)}>{dates.map((date,i)=>
       <option key={date} value={date}>{date}{series.every(s=>s[view][i]?.value==null)?raw?'（無資料）':'（無法計算）':coverageTag(coverage[i])}</option>)}</select>
     </label>
     <button type="button" className={step} aria-label="選定後一日" disabled={selected===dates.length-1} onClick={()=>setDay(dates[selected+1])}>›</button>
    </div>
    <label className={ui.label+' grid! grid-cols-[2.625rem_1fr] items-center'}>比較日
     <select className={picker} value={chosen} onChange={event=>setAgainst(event.target.value)}>
      <option value="">{automatic===null?'自動（無先前日期）':'自動 · '+dates[automatic]}</option>{dates.map(date=><option key={date} value={date}>{date}</option>)}
     </select>
    </label>
    <p role="status" className="text-xs leading-5 text-zinc-600 dark:text-zinc-300"><strong className="font-semibold text-zinc-900 dark:text-zinc-100">{dates[selected]}</strong>{from&&`（${from} 起 ${size} 天）`} · {coverageLabel(here)}
     {ties&&<span className="sr-only">選定日同值人選代號 {ties}。</span>}
     {missing&&<span className="block text-amber-900 dark:text-amber-200">{raw?'這一天沒有觀測值。':'這一天缺少部分人選的數值，無法計算占比。'}</span>}</p>
   </div>
   {failed?<p className="py-8 text-center text-sm text-zinc-500 lg:col-start-1 lg:row-span-2 lg:row-start-1">圖表載入失敗，請參考選定日讀值。</p>
    :<div data-drawn={drawn||undefined} className="mayor-chart min-w-0 lg:col-start-1 lg:row-span-2 lg:row-start-1">
    {/* Follows the readings down the page, below the site header, so lines and values stay together.
        On phones the whole block sticks (globals.css), only on screens tall enough to show both. */}
    <div className="lg:sticky lg:top-20">
     <div ref={ref} role="img" aria-label={`${label}。縱軸 0 至 ${raw?compact(axis.max):`${axis.max}%`}。各人數值見選定日讀值。`} className="h-[clamp(12rem,30svh,19rem)] w-full lg:h-[28rem]"/>
     <noscript><p className="text-sm">趨勢圖與選日需要 JavaScript。逐日數值請看下方「觀測資料」表格。</p></noscript>
    </div></div>}
   <div role="group" aria-label={`${dates[selected]} 各人讀值，按人物可突顯線條`} className="min-w-0 lg:hidden" data-mayor-values>
    <p className="mb-1 text-xs leading-5 text-zinc-600 tabular-nums dark:text-zinc-300">{dates[selected]} {raw?`${unit}（占比）`:`占比（${unit}）`}{baseline!==null&&`，較 ${dates[baseline]!.slice(5)}${overlap>0?`（重疊 ${overlap} 天）`:''}${raw?'':' 變化為百分點'}`} {tieNote}</p>
    <div className="grid grid-cols-2 gap-1 sm:grid-cols-3">{rows.map(row=>
     <button type="button" key={row.name} aria-pressed={focus===row.name} onClick={()=>setFocused(focus===row.name?null:row.name)}
      className={'min-h-11 min-w-0 rounded-md border px-1.5 py-0.5 text-left text-xs leading-5 tabular-nums '+(focus===row.name?'border-zinc-900 bg-zinc-100 ring-1 ring-zinc-900 dark:border-zinc-100 dark:bg-zinc-800 dark:ring-zinc-100':'border-zinc-300 dark:border-zinc-700')}>
      <span className="flex items-start gap-1"><CodeBadge code={row.code} color={row.color}/><span className="sr-only">{row.code} </span><span className={'min-w-0 [overflow-wrap:anywhere] '+(focus===row.name?'font-semibold underline underline-offset-4':'')}>{row.name}</span></span>
      <span className="flex flex-wrap items-baseline gap-x-1.5"><strong className="text-sm font-semibold">{raw?count(row.raw):percent(row.share)}</strong><span className="text-zinc-600 dark:text-zinc-300">（{raw?percent(row.share):count(row.raw)}）</span></span>
      {baseline!==null&&<span className="block text-zinc-600 dark:text-zinc-300">較 {dates[baseline]!.slice(5)} <span className="font-medium text-zinc-900 dark:text-zinc-100">{changeText(row.change,view)}</span></span>}
      {row.peak&&<span className="block text-zinc-600 dark:text-zinc-300">最高 {raw?compact(row.peak.value):percent(row.peak.value)}（{row.peak.days.length>1&&'首次 '}{dates[row.peak.index]!.slice(5)}）</span>}
     </button>)}</div>
   </div>
   <div className="@container min-w-0 space-y-2 max-lg:mt-2 lg:col-start-2">
    {baseline!==null&&<p className="lg:hidden text-xs leading-5 text-zinc-600 dark:text-zinc-300">{!chosen&&'自動比較 7 天前，未滿 7 天則取期初。'}變化＝{dates[selected]} − {dates[baseline]}{limits.length>0&&<span className="text-amber-900 dark:text-amber-200">。{limits.join('；')}</span>}。</p>}
    <details className="text-sm lg:hidden"><summary className="min-h-11 cursor-pointer py-2.5">跳到各人本期最高日</summary>
     <div className="grid grid-cols-2 gap-1">{rows.map(row=>row.peak&&<button type="button" key={row.name} className={ui.button+' justify-between gap-1 px-2 text-xs tabular-nums'} onClick={()=>setDay(dates[nextPeakDay(row.peak!,selected)])}
      aria-label={`${row.name}本期最高，跳到 ${dates[nextPeakDay(row.peak,selected)]}`}><span className="min-w-0 text-left [overflow-wrap:anywhere]">{row.code} {row.name}</span><span className="shrink-0">{dates[nextPeakDay(row.peak,selected)]!.slice(5)}</span></button>)}</div>
     <p className="mt-1 text-xs leading-5 text-zinc-600 dark:text-zinc-300">A、B 等是圖上代號，不是候選人號次。</p>
    </details>
    <div className="overflow-x-auto max-lg:hidden">
    <table className="mayor-readings text-sm tabular-nums [&_td]:whitespace-nowrap [&_td]:px-1 @max-[22rem]:[&_td]:px-0.5 [&_td]:py-1 [&_th]:px-1 [&_th]:py-1">
     <caption className="pb-1 text-left text-xs leading-5 text-zinc-600 dark:text-zinc-300"><strong className="font-semibold text-zinc-900 dark:text-zinc-100">{dates[selected]} 讀值與變化。</strong>{tieNote} 按人物可突顯線條，再按一次取消。A、B 等是圖上代號，不是候選人號次。橫條與圖表縱軸同尺度，0 至 {raw?compact(axis.max):`${axis.max}%`}。</caption>
     <thead><tr><th scope="col">人物</th><th scope="col" className="text-right">{raw?unit:'占比'}<br/>{raw?'占比':unit}</th>
      <th scope="col" className="text-right">{baseline===null?'前後變化':<>較 {dates[baseline]!.slice(5)}</>}{!raw&&<><br/>百分點</>}{overlap>0&&<span className="block font-normal text-amber-900 dark:text-amber-200">重疊 {overlap} 天</span>}</th>
      <th scope="col" className="text-right">本期最高<br/>點日期跳轉</th></tr></thead>
     <tbody>{rows.map(row=><tr key={row.name} data-focused={focus===row.name||undefined}>
      <th scope="row" className="min-w-20 whitespace-normal align-middle text-sm text-zinc-900 dark:text-zinc-100">
       <button type="button" aria-pressed={focus===row.name} aria-label={`突顯 ${row.code} ${row.name}`} onClick={()=>setFocused(focus===row.name?null:row.name)}
        className={'flex min-h-11 w-full items-center gap-1 rounded px-0.5 text-left [overflow-wrap:anywhere] hover:bg-zinc-100 dark:hover:bg-zinc-800 '+(focus===row.name?'font-semibold underline underline-offset-4':'')}>
        <CodeBadge code={row.code} color={row.color}/><span className="min-w-0">{row.name}</span>
       </button></th>
      <td className="text-right align-middle"><strong className="block font-semibold">{raw?count(row.raw):percent(row.share)}</strong>
       {/* Same scale as the chart axis, so lengths compare the six people without colour. */}
       {row[view]!==null&&<span aria-hidden="true" className="my-0.5 block h-1 rounded-sm bg-zinc-100 dark:bg-zinc-800"><span className="block h-full rounded-sm bg-zinc-500 dark:bg-zinc-400" style={{width:`${Math.min(100,row[view]!/axis.max*100)}%`}}/></span>}
       <span className="block text-xs text-zinc-600 dark:text-zinc-300">{raw?percent(row.share):count(row.raw)}</span></td>
      <td className="text-right align-middle">{changeText(row.change,view)}</td>
      <td className="text-right align-middle">{row.peak?<button type="button" className="inline-flex min-h-11 flex-col items-end justify-center rounded px-1 hover:bg-zinc-100 dark:hover:bg-zinc-800" onClick={()=>setDay(dates[nextPeakDay(row.peak!,selected)])}
       aria-label={`${row.name}本期最高 ${raw?count(row.peak.value):percent(row.peak.value)}${coverageTag(coverage[row.peak.index])}${row.peak.days.length>1?`，共 ${row.peak.days.length} 日達到，首次 ${dates[row.peak.index]}`:''}，跳到 ${dates[nextPeakDay(row.peak,selected)]}`}>
       <span>{raw?compact(row.peak.value):percent(row.peak.value)}</span><span className="text-xs text-brand-700 underline underline-offset-2 dark:text-brand-400">{row.peak.days.length>1&&'首次 '}{dates[row.peak.index]!.slice(5)}</span>
       {row.peak.days.length>1&&<span className="text-xs text-zinc-600 dark:text-zinc-300">共 {row.peak.days.length} 日</span>}
       {coverageTag(coverage[row.peak.index])&&<span className="text-xs text-amber-900 dark:text-amber-200">{coverageTag(coverage[row.peak.index]).slice(1,-1)}</span>}</button>:'—'}</td>
     </tr>)}</tbody>
    </table>
    </div>
    {baseline!==null&&<p className="max-lg:hidden text-xs leading-5 text-zinc-600 dark:text-zinc-300">{!chosen&&'自動比較 7 天前，未滿 7 天則取期初。'}變化＝{dates[selected]} − {dates[baseline]}{limits.length>0&&<span className="text-amber-900 dark:text-amber-200">。{limits.join('；')}</span>}。</p>}
   </div>
  </div>
 </div>;
}
