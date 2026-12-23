'use client';
import {useEffect,useRef,useState} from 'react';
import {clockTime,count,taipeiCalendarDate} from '@/lib/format';
import {ObservationValue} from './ObservationValue';
import {CoverageDisclosure} from './CoverageDisclosure';
import {chartTimeLabel,chartWindow,moveChartWindow,type ChartWindow} from '@/lib/chart-window';
import {table} from '@/lib/table-styles';
import {reportStyle as ui} from '@/lib/report-styles';
import {ReportDateFilter} from './ReportDateFilter';
import TableScroller from './TableScroller';
import {coverageCount,incompleteCoverageNote,type BucketCoverage} from '@/lib/bucket-coverage';
import type {ECharts} from '@/lib/echarts';
import {timeChartOption,type ChartPoint} from '@/lib/time-chart-option';
export type {ChartPoint};

// Each hourly panel spans a Taipei day, which can straddle two UTC dates.
// Keep the full instants in the caption, tooltip and accessible table.
export function hourlyChartOption(option:ReturnType<typeof timeChartOption>,points:ChartPoint[]){
 const day=taipeiCalendarDate(points[0]?.time);
 if(!day || !points.every(p=>p.time.includes('T') && taipeiCalendarDate(p.time)===day))return option;
 const times=points.map(p=>clockTime(p.time));
 const available=points.filter(p=>Number.isFinite(p.value));
 const single=available.length===1?available[0]:undefined;
 const index=single?points.indexOf(single):-1;
 return {...option,
  xAxis:{...option.xAxis,data:times},
  tooltip:{...option.tooltip,triggerOn:'mousemove|click',formatter:(params:unknown)=>{
   const index=Array.isArray(params)?params[0]?.dataIndex:undefined;
   if(typeof index!=='number'||!points[index])return '';
   const value=points[index].value;
   return `${day} ${times[index]}\n${Number.isFinite(value)?count(value)+' '+option.yAxis.name:'無觀測值'}`;
  }},
  series:option.series.map(series=>({...series,symbolSize:single?8:5,
   label:single?{show:true,position:single.value===0?'top':'bottom',color:option.tooltip.textStyle.color,
    align:index<points.length/3?'left':index>=points.length*2/3?'right':'center',
    formatter:times[index]+' · '+count(single.value)}:undefined})),
 };
}
/** `coverage` (index-aligned with points) is optional and only given by /mayor: it splits the
 * line into solid complete and dashed/hollow incomplete parts and adds the coverage notes.
 * `compact` is for small multiples under their own heading: a shorter plot without the
 * one-entry legend that would repeat that heading. */
export function TimeChart({points,label,unit,coverage,compact=false,hourly=false}:{points:ChartPoint[];label:string;unit:string;coverage?:BucketCoverage[];compact?:boolean;hourly?:boolean}){
 const note=coverage?incompleteCoverageNote(coverage):null,coverageKey=coverage?JSON.stringify(coverage):'';
 const ref=useRef<HTMLDivElement>(null),chartRef=useRef<ECharts|undefined>(undefined),[failed,setFailed]=useState(false),[range,setRange]=useState<ChartWindow>(()=>chartWindow(points.length)),current=useRef(range);
 current.current=range;
 const available=points.filter(p=>p.value!==null&&Number.isFinite(p.value));
 const observed=available.length, single=observed===1?available[0]:undefined;
 useEffect(()=>{setRange(chartWindow(points.length));},[points]);
 useEffect(()=>{
  if(observed<2)return;
  setFailed(false);
  let disposed=false,chart:ECharts|undefined,resize:ResizeObserver|undefined,observer:MutationObserver|undefined;
  async function load(){
   const echarts=await import('@/lib/echarts');
   if(disposed||!ref.current)return;
   chart=echarts.init(ref.current,undefined,{renderer:'svg'});
   chartRef.current=chart;
   // Colours come from the theme's CSS variables, so the option is rebuilt when data-theme changes.
   const render=()=>{
    const style=getComputedStyle(document.documentElement);
    const theme={
     muted:style.getPropertyValue('--muted').trim(),
     line:style.getPropertyValue('--line').trim(),
     accent:style.getPropertyValue('--accent').trim(),
     panel:style.getPropertyValue('--panel').trim(),
     color:style.getPropertyValue('--foreground').trim(),
     fontFamily:style.fontFamily,
    };
    const option=timeChartOption({points,label,unit,coverage,compact,window:current.current,theme});
    chart?.setOption(hourly && !coverage ? hourlyChartOption(option,points) : option);
   };
   chart.on('datazoom',()=>{
    const zoom=(chart?.getOption().dataZoom as {startValue?:number;endValue?:number}[]|undefined)?.[0];
    if(!zoom)return;
    setRange(previous=>{
     const next=chartWindow(points.length,zoom.startValue,zoom.endValue);
     return next.start===previous.start&&next.end===previous.end?previous:next;
    });
   });
   render();
   resize=new ResizeObserver(()=>chart?.resize());
   resize.observe(ref.current);
   observer=new MutationObserver(render);
   observer.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
  }
  void load().catch(()=>{if(!disposed)setFailed(true);});
  return()=>{
   disposed=true;
   resize?.disconnect();
   observer?.disconnect();
   chart?.dispose();
   chartRef.current=undefined;
  };
 // Coverage is keyed by content: a new array with the same counts must not rebuild the chart.
 },[points,label,unit,observed,coverageKey,compact,hourly]);
 useEffect(()=>{chartRef.current?.dispatchAction({type:'dataZoom',startValue:range.start,endValue:range.end},{silent:true});},[range]);
 const width=range.end-range.start+1,button='rounded px-2.5 py-0.5 text-xs disabled:cursor-default disabled:opacity-40';
 // A window choice only when there is more than one; a short series shows whole and needs no controls.
 const sizes=[points.length,...(points.length>30?[30]:[]),...(points.length>7?[7]:[])];
 if(single)return <figure className="m-0 space-y-2">
  <figcaption className="text-sm tabular-nums">
   <strong className="mr-3 text-xl">{count(single.value)} {unit}</strong>{chartTimeLabel(single.time)}
   <span className="mt-1 block text-zinc-600 dark:text-zinc-300">唯一有效觀測，無法判讀趨勢。</span>
  </figcaption>
  {coverage&&<CoverageDisclosure coverage={coverage}/>}
  <ChartValues points={points} label={label} unit={unit} coverage={coverage} observed={observed}/>
 </figure>;
 return <figure className="m-0 space-y-3">{observed>0?<>{sizes.length>1&&<div className="flex flex-wrap items-center justify-between gap-2"><div className="inline-flex rounded-md bg-zinc-100 p-0.5 dark:bg-zinc-800" role="group" aria-label="圖表顯示範圍">{sizes.map(size=><button type="button" key={size} aria-pressed={width===size&&range.end===points.length-1} className={button+' '+(width===size&&range.end===points.length-1?'bg-white font-medium shadow-sm dark:bg-zinc-700':'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100')} onClick={()=>setRange(chartWindow(points.length,points.length-size,points.length-1))}>{size===points.length?'全部':`最近 ${size} 點`}</button>)}</div><div className="flex items-center gap-2 text-xs text-zinc-500"><button type="button" className={button} aria-label="較早：顯示更早的觀測區間" disabled={range.start===0} onClick={()=>setRange(moveChartWindow(points.length,range,-1))}>← 較早</button><button type="button" className={button} aria-label="較新：顯示較新的觀測區間" disabled={range.end>=points.length-1} onClick={()=>setRange(moveChartWindow(points.length,range,1))}>較新 →</button></div></div>}<div ref={ref} className={compact?'h-56 w-full sm:h-60':'h-72 w-full sm:h-80'} role="img" aria-label={note?`${label}。${note}`:label}/><figcaption className="space-y-1 text-xs text-zinc-500"><p>{points[range.start]&&chartTimeLabel(points[range.start]!.time)} ～ {points[range.end]&&chartTimeLabel(points[range.end]!.time)}</p>{coverage&&<CoverageDisclosure coverage={coverage}/>}</figcaption></>:<p className="text-sm text-zinc-500">這個期間尚無有效觀測值。</p>}{failed&&<p role="status" className="text-sm text-zinc-500">圖表暫時無法顯示，請展開下方數值表格。</p>}
 <ChartValues points={points} label={label} unit={unit} coverage={coverage} observed={observed}/>
 </figure>;
}

export function ChartValues({points,label,unit,coverage,observed,summary}:{
 points:ChartPoint[];label:string;unit:string;coverage?:BucketCoverage[];observed:number;summary?:string;
}){
 const daily=points.every(p=>/^\d{4}-\d{2}-\d{2}$/.test(p.time));
 return <details className="min-w-0 text-sm text-zinc-600 dark:text-zinc-300">
  <summary className="cursor-pointer py-2.5 [overflow-wrap:anywhere]">
   {summary||'查看數值表格'}（{points.length} 個時點、{observed} 筆有效觀測）
  </summary>
  <ReportDateFilter label={label} known={daily?observed:0} total={points.length}>
  <TableScroller label={label+'數值表格'}><table className={'w-full text-left text-sm '+table.nowrap}><thead className="text-xs"><tr><th className={table.cell}>觀測時間</th><th className={table.num}>{unit||"數值"}</th>{coverage&&<th className={table.num}>有資料的分類日</th>}</tr></thead><tbody>{points.map((point,index)=><tr data-date-gap={daily&&!Number.isFinite(point.value)||undefined} className={table.row} key={`${point.time}-${index}`}><th scope="row" className={table.cell+" font-normal"}>{chartTimeLabel(point.time)}</th><td className={table.num}><ObservationValue value={point.value}/></td>{coverage&&<td className={table.num}>{coverageCount(coverage[index])}{coverage[index]?.status==='complete'||coverage[index]?.status==='provisional'?'':<small className="ml-1.5">{coverage[index]?.status==='partial'?'未完整':'涵蓋未知'}</small>}</td>}</tr>)}</tbody></table></TableScroller>
  </ReportDateFilter>
 </details>;
}

/** Cumulative views are a column on the current page, not an API trend mode.
 * Keep gaps on that page and leave the requested series and URL untouched. */
export function ChannelViewSwitch({points,paged}:{points:ChartPoint[];paged:boolean}){
 const [show,setShow]=useState(false);
 const label=(paged?'本頁':'')+'累計實測觀看';
 const available=points.filter(point=>Number.isFinite(point.value));
 if(!available.length)return null;
 return <div className="mt-2">
  <button type="button" aria-expanded={show} className={show?ui.button:ui.primary} onClick={()=>setShow(!show)}>
   {show?'收合':'查看'}{label}（{available.length} 日）
  </button>
  {show&&<div className="mt-3">
   <p className="mb-2 text-sm">取自頻道逐日歷史紀錄。頻道概覽另列最新公開累計值，兩者的取樣時間與來源可能不同。</p>
   {available.length>1&&available.length<=4&&<dl className="mb-2 divide-y divide-zinc-200 tabular-nums dark:divide-zinc-700">
    {available.map(point=><div key={point.time} className="flex flex-wrap justify-between gap-2 py-1">
     <dt>{chartTimeLabel(point.time)}</dt><dd className="font-medium">{count(point.value)} 次</dd>
    </div>)}
   </dl>}
   {available.length>1&&available.length<=4&&points.length>available.length*2?
    <div className="space-y-1 text-sm">
     <p className="text-zinc-600 dark:text-zinc-300">共 {points.length} 個時點，僅以上 {available.length} 筆有紀錄。其餘日期未補零。</p>
     <details><summary className="min-h-11 cursor-pointer py-3 font-medium">展開完整時間軸與每日數值</summary>
      <TimeChart points={points} label={label} unit="次"/>
     </details>
    </div>:<TimeChart points={points} label={label} unit="次"/>}
  </div>}
 </div>;
}
