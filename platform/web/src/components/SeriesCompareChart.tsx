'use client';
import {useEffect,useRef,useState} from 'react';
import {chartTimeLabel} from '@/lib/chart-window';
import {compact,count} from '@/lib/format';
import {reportStyle as ui} from '@/lib/report-styles';
import {compareStyle,COMPARE_MAX_SERIES,shareSeries} from '@/lib/series-compare';
import type {ChartPoint} from './Charts';
type Series={name:string;unit:string;points:ChartPoint[]};
/** Every compared series on one shared axis, so their levels and turns can be read against each
 * other (/tags/compare terms, /live/trends/daily categories). Colours follow the series' position in
 * the request (never its rank), camp names keep their political colour, and a second pass over the
 * slots is dashed with triangle markers. Clicking a legend entry hides or shows that line, and
 * (without `shareHeading`) the 全選／反選 buttons flip them all; the choice survives theme changes and the tooltip lists only
 * visible lines. Four or fewer lines are also labelled at their ends. The report's observation table
 * below is the value view for readers who cannot tell the hues apart. Missing days stay gaps.
 * With `shareHeading`, a 數值／比例 switch redraws the visible lines as a 100% stacked area of each one's
 * share of their daily total (only for additive metrics); hiding a line renormalises the rest. */
export function SeriesCompareChart({series,label,max=COMPARE_MAX_SERIES,shareHeading}:{series:Series[];label:string;max?:number;shareHeading?:string}){
 const shown=series.slice(0,max),dates=shown.reduce<string[]>((longest,s)=>s.points.length>longest.length?s.points.map(p=>p.time):longest,[]);
 const unit=shown[0]?.unit??'',ref=useRef<HTMLDivElement>(null),[failed,setFailed]=useState(false),[mode,setMode]=useState<'value'|'share'>('value'),key=JSON.stringify(shown),kept=useRef<Record<string,boolean>>({});
 const ratio=!!shareHeading&&mode==='share'&&shown.length>1;
 const observed=shown.some(s=>s.points.some(p=>p.value!==null&&Number.isFinite(p.value)));
 useEffect(()=>{if(!observed)return;setFailed(false);let disposed=false,chart:import('@/lib/echarts').ECharts|undefined,resize:ResizeObserver|undefined,observer:MutationObserver|undefined,selected:Record<string,boolean>=kept.current;
  async function load(){const echarts=await import('@/lib/echarts');if(disposed||!ref.current)return;chart=echarts.init(ref.current,undefined,{renderer:'svg'});
   const render=()=>{const root=document.documentElement,style=getComputedStyle(root),muted=style.getPropertyValue('--muted').trim(),line=style.getPropertyValue('--line').trim(),panel=style.getPropertyValue('--panel').trim(),fg=style.getPropertyValue('--foreground').trim(),theme=root.dataset.theme==='dark'?'dark':'light',labelled=shown.length<=4,
     percent=ratio?shareSeries(shown.map(s=>s.points.map(p=>p.value)),shown.map(s=>selected[s.name]!==false)):[],pct=(v:number|null|undefined)=>v==null?'—':`${v.toFixed(1)}%`,
     width=ref.current?.clientWidth??0,compactLegend=!!shareHeading&&width<380&&labelled&&shown.every(row=>row.name.length<=2),
     twoRows=compactLegend&&width<260&&shown.length>2,
     wrap=shown.length>COMPARE_MAX_SERIES&&width>=900,
     endLabel={show:labelled,formatter:'{a}',color:fg,fontSize:12,...(shareHeading?{lineHeight:16}:{})};
    chart?.setOption({animation:false,aria:{enabled:true,label:{description:`${label}${ratio?'（占比）':''}：${shown.map(s=>s.name).join('、')}`}},textStyle:{fontFamily:style.fontFamily,color:muted,fontSize:12},
     legend:{type:wrap||compactLegend?'plain':'scroll',left:0,top:0,selected,
      ...(twoRows?{width:144}:{right:0}),
      itemGap:compactLegend&&width<290?10:16,textStyle:{color:fg,fontSize:12},inactiveColor:muted,
      selector:!shareHeading&&shown.length>2?[{type:'all',title:'全選'},{type:'inverse',title:'反選'}]:false,
      selectorLabel:{color:fg,borderColor:line}},
     grid:{left:compactLegend?40:56,right:compactLegend?36:labelled?72:24,top:wrap||twoRows?92:64,bottom:32},
     tooltip:{trigger:'axis',renderMode:'richText',confine:true,backgroundColor:panel,borderColor:line,textStyle:{color:fg,fontSize:12},
      formatter:(params:unknown)=>{const index=(Array.isArray(params)?params[0]:params as {dataIndex?:number})?.dataIndex??0;return [chartTimeLabel(dates[index]??''),...shown.flatMap((s,i)=>selected[s.name]===false?[]:[ratio?`${s.name}：${pct(percent[i]?.[index])}（${count(s.points[index]?.value)}）`:`${s.name}：${count(s.points[index]?.value)}`])].join('\n');}},
     xAxis:{type:'category',data:dates.map(chartTimeLabel),axisLabel:{hideOverlap:true,color:muted,formatter:compactLegend?(date:string)=>date.slice(5).replace('-','/'):undefined},axisLine:{lineStyle:{color:line}}},
     yAxis:ratio?{type:'value',min:0,max:100,name:'占比',axisLabel:{color:muted,formatter:(v:number)=>`${v}%`},splitLine:{lineStyle:{color:line}}}:{type:'value',min:0,name:unit,nameTextStyle:compactLegend?{align:'left'}:undefined,axisLabel:{color:muted,formatter:(v:number)=>compact(v)},splitLine:{lineStyle:{color:line}}},
     series:shown.map((s,i)=>{
      const look=compareStyle(s.name,i,theme);
      return {name:s.name,type:'line',data:ratio?percent[i]:s.points.map(p=>p.value),connectNulls:false,
       showSymbol:!ratio,symbol:look.symbol,symbolSize:compactLegend?5:8,itemStyle:{color:look.color},lineStyle:{width:ratio?1:2,type:look.dashed?'dashed':'solid'},
       endLabel,labelLayout:shareHeading?{moveOverlap:'shiftY'}:undefined,
       ...(ratio?{stack:'share',areaStyle:{opacity:look.dashed?0.45:0.7},emphasis:{focus:'series'}}:{})};
     })},true);};
   render();
   // setOption(…,true) rebuilds the legend, so keep the reader's on/off choice and redraw with it.
   const remember=()=>{const legend=(chart?.getOption() as {legend?:{selected?:Record<string,boolean>}[]}|undefined)?.legend?.[0];selected=kept.current={...legend?.selected};if(ratio)render();};
   for(const event of ['legendselectchanged','legendselectall','legendinverseselect'])chart.on(event,remember);
   // A width change can switch the legend between wrapped and scrolling, so redraw before resizing.
   resize=new ResizeObserver(()=>{render();chart?.resize();});resize.observe(ref.current);observer=new MutationObserver(render);observer.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
  }
  void load().catch(()=>{if(!disposed)setFailed(true);});return()=>{disposed=true;resize?.disconnect();observer?.disconnect();chart?.dispose();};
 // The series are keyed by content, so an equal payload does not rebuild the chart.
 },[key,label,observed,ratio,shareHeading]);
 const plot=!observed?<p className="text-sm text-zinc-500">這個期間尚無有效觀測值。</p>
  :failed?<p role="status" className="py-8 text-center text-sm text-zinc-500">圖表暫時無法顯示，請展開下方數值表格。</p>
  :<div ref={ref} role="img" aria-label={`${label}${ratio?'（占所選分類合計的比例）':''}：${shown.map(s=>s.name).join('、')}，${dates[0]?chartTimeLabel(dates[0]):''}～${dates.length?chartTimeLabel(dates[dates.length-1]!):''}`} className={`h-80 w-full lg:h-96 ${shareHeading?'max-sm:h-96':''}`}/>;
 if(!shareHeading)return <figure className="m-0">{plot}</figure>;
 return <figure className="m-0">
  <figcaption className="mb-3 mt-6 flex flex-wrap items-center justify-between gap-2">
   <h2 className="scroll-mt-20 text-base font-semibold">{shareHeading}</h2>
   {observed&&!failed&&shown.length>1&&<div role="group" aria-label="圖表顯示方式" className="inline-flex rounded-md bg-zinc-100 p-0.5 text-sm dark:bg-zinc-800">
    {([['value','數值'],['share','比例']] as const).map(([value,text])=><button key={value} type="button" aria-pressed={mode===value} onClick={()=>setMode(value)}
     className={'rounded px-2.5 py-1 max-sm:min-h-10 '+(mode===value?'bg-white font-medium shadow-sm dark:bg-zinc-700':'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100')}>{text}</button>)}
   </div>}
  </figcaption>
  <div className={ui.panel+' max-sm:px-2'}>{plot}</div>
 </figure>;
}
