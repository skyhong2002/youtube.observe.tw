'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {chartTimeLabel,chartWindow} from '@/lib/chart-window';
import {clockTime,compact,count,taipeiCalendarDate} from '@/lib/format';
import {reportStyle as ui} from '@/lib/report-styles';
import {compareStyle,COMPARE_MAX_SERIES,shareSeries} from '@/lib/series-compare';
import type {ReportSeries} from '@/lib/report-contract';
import type {ChartTheme} from '@/lib/time-chart-option';
import {ChartRange} from './Charts';

type Props={series:ReportSeries[];label:string;heading:string;hourly?:boolean;byDate?:boolean};
type Mode='value'|'share';
type Selection=Record<string,boolean>;

/** A matrix compares dates at the same Taipei hour. Group hours keep the date in the tooltip. */
export function comparisonOption({series,label,hourly,byDate,ratio,selected,width,theme,dark}:Omit<Props,'heading'>&{
 ratio:boolean;selected:Selection;width:number;theme:ChartTheme;dark:boolean;
}){
 const {muted,line,panel,color,fontFamily}=theme;
 const first=series[0]!,clock=hourly&&(byDate||taipeiCalendarDate(first.points[0]?.time)===taipeiCalendarDate(first.points.at(-1)?.time));
 const dates=first.points.map(p=>clock?clockTime(p.time):chartTimeLabel(p.time));
 const labelled=series.length<=4 && series.every(s=>s.name.length<=6);
 const small=width<380 && labelled && series.every(s=>s.name.length<=2);
 const wrap=series.length>COMPARE_MAX_SERIES && series.length<=16 && width>=900 && series.every(s=>s.name.length<=6);
 const visible=series.map(s=>selected[s.name]!==false);
 const percent=ratio?shareSeries(series.map(s=>s.points.map(p=>p.value)),visible):[];
 const long=series.length>12 || series.some(s=>s.name.length>14);
 const tooltipText=(params:unknown)=>{
  const index=(Array.isArray(params)?params[0]:params as {dataIndex?:number})?.dataIndex??0;
  const time=byDate?dates[index]:chartTimeLabel(first.points[index]?.time??'');
  return [time,...series.flatMap((s,i)=>{
   if(selected[s.name]===false)return [];
   const value=count(s.points[index]?.value),share=percent[i]?.[index];
   return [s.name+'：'+(ratio?(share==null?'—':share.toFixed(1)+'%')+'（'+value+'）':value)];
  })].join('\n');
 };
 return {
  animation:false,aria:{enabled:true,label:{description:label+'：'+series.filter((_,i)=>visible[i]).map(s=>s.name).join('、')}},textStyle:{fontFamily,color:muted,fontSize:12},
  legend:{type:wrap||small?'plain':'scroll',left:0,top:0,selected:{...selected},
   ...(small&&width<260?{width:144}:{right:0}),
   itemGap:small&&width<290?10:16,textStyle:{color,fontSize:12},
   formatter:(name:string)=>name.length>16?name.slice(0,15)+'…':name,inactiveColor:muted,
  },
  grid:{left:small?40:56,right:small?36:labelled?80:24,top:wrap||small&&width<260?92:64,bottom:32},
  tooltip:{trigger:'axis',triggerOn:'mousemove|click',confine:true,backgroundColor:panel,borderColor:line,textStyle:{color,fontSize:12},
   // Keep long lists scrollable and render reader-supplied terms as text.
   ...(long?{renderMode:'html',enterable:true,formatter:(params:unknown)=>{
    const list=document.createElement('div');
    list.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;max-height:240px;overflow:auto;max-width:'+Math.max(100,width-48)+'px';
    list.textContent=tooltipText(params);
    return list;
   }}:{renderMode:'richText',formatter:tooltipText})},
  xAxis:{type:'category',data:dates,axisLabel:{hideOverlap:true,color:muted,
   formatter:small&&!hourly?(date:string)=>date.slice(5).replace('-','/'):undefined},axisLine:{lineStyle:{color:line}}},
  yAxis:ratio?{type:'value',min:0,max:100,name:'占比',axisLabel:{color:muted,formatter:(v:number)=>v+'%'},splitLine:{lineStyle:{color:line}}}
   :{type:'value',name:first.unit,nameTextStyle:small?{align:'left'}:undefined,axisLabel:{color:muted,formatter:(v:number)=>compact(v)},splitLine:{lineStyle:{color:line}}},
  series:series.map((s,i)=>{
   const look=compareStyle(s.name,i,dark?'dark':'light');
   const data=ratio?percent[i]!:s.points.map(p=>p.value);
   // ECharts otherwise thins markers with the axis ticks, hiding isolated observations.
   const sparse=ratio||dates.length>30;
   return {name:s.name,type:'line',data,connectNulls:false,showAllSymbol:true,symbol:look.symbol,
    symbolSize:(_value:unknown,{dataIndex:i}:{dataIndex:number})=>
     sparse&&(data[i-1]!=null||data[i+1]!=null)?0:small?5:7,itemStyle:{color:look.color},lineStyle:{width:2,type:look.line},
    endLabel:{show:labelled,formatter:'{a}',color,fontSize:12,lineHeight:16},labelLayout:{moveOverlap:'shiftY'},
    ...(ratio?{stack:'share',areaStyle:{opacity:i>=COMPARE_MAX_SERIES?0.45:0.7}}:{})};
  }),
 };
}

export function SeriesCompareChart({series,label,heading,hourly=false,byDate=false}:Props){
 const total=series[0]?.points.length??0;
 const [mode,setMode]=useState<Mode>('value'),[range,setRange]=useState(()=>chartWindow(total));
 const [failed,setFailed]=useState(false),ref=useRef<HTMLDivElement>(null);
 const [selected,setSelected]=useState<Selection>({});
 const legendStart=useRef(0);
 const active=series.filter(s=>selected[s.name]!==false);
 const redraw=useRef<((selection:Selection)=>void)|null>(null);
 const observed=series.some(s=>s.points.some(p=>Number.isFinite(p.value)));
 const additive=series.every(s=>s.unit!=='重要度' && s.points.every(p=>p.value==null||p.value>=0));
 const ratio=mode==='share'&&additive;
 const shown=useMemo(()=>series.map(s=>({...s,points:s.points.slice(range.start,range.end+1)})),[series,range]);
 const dates=shown[0]?.points.map(p=>byDate?clockTime(p.time):chartTimeLabel(p.time))??[];
 const timeLabel=dates.length?dates[0]+'～'+dates.at(-1):'';
 const description=label+(ratio?'（占所選合計的比例）':'')+'，'+timeLabel;
 const visible=shown.filter(s=>selected[s.name]!==false);
 const hasShare=ratio && dates.some((_,i)=>visible.every(s=>Number.isFinite(s.points[i].value))
  && visible.some(s=>(s.points[i].value??0)>0));
 useEffect(()=>{
  if(!observed)return;
  setFailed(false);
  let disposed=false,chart:import('@/lib/echarts').ECharts|undefined,resize:ResizeObserver|undefined,observer:MutationObserver|undefined;
  let current=selected;
  // A checkbox can change while the dynamic chart import is still in flight.
  redraw.current=(selection)=>{current=selection;};
  async function load(){
   const echarts=await import('@/lib/echarts');
   if(disposed||!ref.current)return;
   chart=echarts.init(ref.current,undefined,{renderer:'svg'});
   const render=()=>{
    const root=document.documentElement,style=getComputedStyle(root);
    const theme={muted:style.getPropertyValue('--muted').trim(),line:style.getPropertyValue('--line').trim(),
     panel:style.getPropertyValue('--panel').trim(),color:style.getPropertyValue('--foreground').trim(),
     accent:style.getPropertyValue('--accent').trim(),fontFamily:style.fontFamily};
    const option=comparisonOption({series:shown,label:description,hourly,byDate,ratio,selected:current,
     width:ref.current?.clientWidth??0,theme,dark:root.dataset.theme==='dark'});
    chart?.setOption({...option,legend:{...option.legend,scrollDataIndex:legendStart.current}},true);
   };
   // The share denominator changes with the legend. Preserve choices across redraws and modes.
   const remember=()=>{
    const legend=(chart?.getOption() as {legend?:{selected?:Selection}[]}|undefined)?.legend?.[0];
    setSelected({...legend?.selected});
   };
   chart.on('legendscroll',()=>{
    const legend=(chart?.getOption() as {legend?:{scrollDataIndex?:number}[]})?.legend?.[0];
    legendStart.current=legend?.scrollDataIndex??0;
   });
   chart.on('legendselectchanged',remember);
   redraw.current=(selection)=>{if(current!==selection||ratio){current=selection;render();}};
   render();
   resize=new ResizeObserver(()=>{chart?.resize();render();});
   resize.observe(ref.current);
   observer=new MutationObserver(render);
   observer.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
  }
  void load().catch(()=>{if(!disposed)setFailed(true);});
  return()=>{disposed=true;redraw.current=null;resize?.disconnect();observer?.disconnect();chart?.dispose();};
 },[shown,description,observed,ratio,hourly,byDate]);
 useEffect(()=>{redraw.current?.(selected);},[selected]);
 // Provide a keyboard alternative to the clickable chart legend.
 const choices=<fieldset className="min-w-0 text-sm sr-only focus-within:not-sr-only">
  <legend className="sr-only">比較曲線</legend>
  <div className="flex gap-4">
   <button type="button" className={ui.link+' min-h-10'} onClick={()=>setSelected({})}>全選</button>
   <button type="button" className={ui.link+' min-h-10'} onClick={()=>setSelected(Object.fromEntries(series.map(s=>[s.name,selected[s.name]===false])))}>反選</button>
  </div>
  <div className="grid grid-cols-2 gap-x-3 sm:grid-cols-3 lg:grid-cols-4">
   {series.map(s=><label key={s.name} className="flex min-h-10 items-center gap-2 wrap-anywhere">
    <input type="checkbox" className="size-4 shrink-0 accent-brand-700" checked={selected[s.name]!==false}
     onChange={event=>setSelected({...selected,[s.name]:event.target.checked})}/>{s.name}
   </label>)}
  </div>
 </fieldset>;
 return <figure className="m-0 min-w-0">
  <figcaption className="mb-3 mt-4 flex flex-wrap items-center justify-between gap-2">
   <h2 className="scroll-mt-20 text-base font-semibold wrap-anywhere">{heading}</h2>
   {observed&&additive&&series.length>1&&<div role="group" aria-label="圖表顯示方式" className="inline-flex rounded-md bg-zinc-100 p-0.5 text-sm dark:bg-zinc-800">
    {([['value','數值'],['share','比例']] as const).map(([value,text])=>
     <button key={value} type="button" aria-pressed={mode===value} onClick={()=>setMode(value)}
      className={'rounded px-2.5 py-1 max-sm:min-h-10 '+(mode===value?'bg-white font-medium shadow-sm dark:bg-zinc-700':'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100')}>{text}</button>)}
   </div>}
  </figcaption>
  {observed&&!active.length&&<p role="status" className="py-1 text-sm">請選擇至少一個比較項目。</p>}
  <div className={ui.panel+' space-y-3 max-sm:px-2'}>
   {!observed?<p className="text-sm text-zinc-500">這個期間尚無有效觀測值。</p>:<>
    <ChartRange total={total} range={range} setRange={setRange}/>
    <div ref={ref} role="img" aria-label={description+'：'+active.map(s=>s.name).join('、')} className={failed?'hidden':'h-80 w-full max-sm:h-96 lg:h-96'}/>
    {failed&&<p role="status" className="py-8 text-center text-sm">圖表暫時無法顯示，請查看下方觀測資料。</p>}
    {ratio&&active.length>0&&!hasShare&&<p role="status" className="text-sm">目前範圍沒有可計算比例的時點，可減少比較項目或切回數值。</p>}
   </>}
  </div>
  {observed&&choices}
 </figure>;
}
