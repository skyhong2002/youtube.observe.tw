import {mayorDay} from './mayor-dates';
import type {ChartPoint} from './Charts';
import {coverageLabel,coverageSeries,coverageTag,type BucketCoverage} from '@/lib/bucket-coverage';
import {compact,count,share as shareNumber} from '@/lib/format';
import type {View} from '@/lib/mayor-view';

/** Pure parts of the /mayor trend chart: axis, reading table and ECharts option. */
export type TrendSeries={name:string;color:string;raw:ChartPoint[];share:ChartPoint[]};
export type Theme={muted:string;line:string;panel:string;fg:string;fontFamily:string};
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
const at=(points:readonly ChartPoint[],index:number|null)=>{const v=index===null?null:points[index]?.value;return finite(v)?v:null;};
export const percent=(v:number|null|undefined)=>finite(v)?shareNumber(v)+'%':'—';

/** Letters, never numbers: 1, 2, 3… beside a candidate would read as an official ballot number. */
export const trendCode=(index:number)=>String.fromCharCode(65+index);

/** What one point adds up, per metric (wording follows MethodNotes' mayor-metrics terms). */
export const RAW_UNITS:Record<string,string>={
 觀看引用:'單位：次。提到該人物的影片目前累計觀看數，不是當日新增觀看',
 影片引用:'單位：部。標題或描述提到該人物的影片',
 重要度:'相對分數，沒有單位，只適合同頁比較',
};

/** Zero-based axis that ends on a round tick just above the data. */
export function niceAxis(top:number,{integer=false,cap=Infinity}:{integer?:boolean;cap?:number}={}){
 if(!finite(top)||top<=0)return {max:Math.min(cap,integer||cap===Infinity?1:5),interval:1};
 const scale=10**Math.floor(Math.log10(top/5));
 const interval=Math.max(integer?1:0,[1,2,5,10].map(step=>step*scale).find(step=>top/step<=5+1e-9)??scale*10);
 return {max:Math.min(cap,Number((Math.ceil(top/interval-1e-9)*interval).toPrecision(12))),interval};
}
export function trendAxis(series:readonly TrendSeries[],view:View,full:boolean){
 if(view==='share'&&full)return {max:100,interval:20};
 const values=series.flatMap(s=>s[view].map(p=>p.value)).filter(finite),top=Math.max(0,...values);
 return niceAxis(top,view==='share'?{cap:100}:{integer:values.every(Number.isInteger)});
}
/** Last date on which the view has any value, or -1. */
export function latestIndex(series:readonly TrendSeries[],view:View){
 for(let i=(series[0]?.raw.length??0)-1;i>=0;i--)if(series.some(s=>at(s[view],i)!==null))return i;
 return -1;
}
/** The date the candidate cards show: the chart's own date when it has one in this period, else the
 * date the chart opens on. `standing` names it, so an older date never passes for the newest. */
export function cardDay(dates:readonly string[],series:readonly TrendSeries[],view:View,chart?:string){
 const newest=latestIndex(series,'raw'),comparable=latestIndex(series,'share'),picked=chart?dates.indexOf(chart):-1;
 const index=picked>=0?picked:view==='share'&&comparable>=0?comparable:newest;
 return {index,newest,linked:picked>=0,standing:index===newest?'本期最新':index===comparable?'本期最新可算占比日':'選定日'};
}
/** The day a reading is compared with: the reader's choice, else seven days earlier (two windows
 * that share no day), else the first day of the period. Never the selected day itself. */
export function baselineIndex(dates:readonly string[],selected:number,chosen?:string){
 const picked=chosen?dates.indexOf(chosen):-1;
 if(picked>=0)return picked===selected?null:picked;
 const week=dates.indexOf(mayorDay(dates[selected],-7)??'');
 return week>=0?week:selected>0?0:null;
}
/** Days that both rolling seven-day windows contain. */
export function sharedDays(a:string,b:string,days=7){
 const gap=Math.abs(Date.parse(a)-Date.parse(b))/86400000;
 return Number.isFinite(gap)?Math.max(0,days-gap):0;
}
export type Reading={name:string;code:string;color:string;raw:number|null;share:number|null;change:number|null;/** The highest value and every date index that reaches it, first date first. */
 peak:{index:number;value:number;days:number[]}|null};
/** One row per listed candidate, in list order. A change needs a value on both dates. */
export function readings(series:readonly TrendSeries[],view:View,selected:number,baseline:number|null):Reading[]{
 return series.map((s,i)=>{
  const now=at(s[view],selected),before=at(s[view],baseline);
  let peak:Reading['peak']=null;
  s[view].forEach((p,index)=>{
   if(!finite(p.value))return;
   if(!peak||p.value>peak.value+1e-9)peak={index,value:p.value,days:[index]};
   else if(Math.abs(p.value-peak.value)<=1e-9)peak.days.push(index);
  });
  return {name:s.name,code:trendCode(i),color:s.color,raw:at(s.raw,selected),share:at(s.share,selected),change:now===null||before===null?null:now-before,peak};
 });
}
/** Where the peak button leads: the next tied date after the selected one, then round to the first. */
export const nextPeakDay=(peak:NonNullable<Reading['peak']>,selected:number)=>peak.days.find(day=>day>selected)??peak.index;
export function changeText(change:number|null,view:View){
 if(change===null)return '—';
 const text=view==='share'?shareNumber(Math.abs(change)):compact(Math.abs(change));
 // A difference that rounds to nothing carries no sign.
 return Number(text)===0?text:(change>0?'+':'−')+text;
}
/** Limits on reading the change between two dates; empty when both windows are complete and separate. */
export function changeLimits(a:BucketCoverage,b:BucketCoverage){
 const both=[a,b],shared=sharedDays(a.date,b.date,a.days);
 return [
  shared>0&&`兩個 ${a.days??7} 日範圍有 ${shared} 天重疊，差異會被攤平`,
  both.some(c=>c.status==='partial'||c.status==='unknown')&&'至少一日來源未完整或涵蓋未知，不能當成聲量增減',
  both.some(c=>(c.pending??0)>0)&&'至少一日仍在累積，數值之後會變動',
 ].filter((note):note is string=>Boolean(note));
}

/** Staggers the line codes over the period, so no two sit on the same date while dates suffice.
 * With fewer dates than lines they share a date and step aside by `shift` pixels. */
export function codePositions(points:readonly ChartPoint[],line:number,lines:number,repeats=1){
 const length=points.length;
 if(!length)return [];
 if(length<lines){
  const rows=Math.ceil(lines/length),index=line%length;
  return at(points,index)===null?[]:[{index,shift:(Math.floor(line/length)-(rows-1)/2)*20}];
 }
 const times=Math.max(1,Math.min(repeats,Math.floor(length/lines))),slot=length/(lines*times),out:{index:number;shift:number}[]=[];
 for(let r=0;r<times;r++){
  const start=Math.floor((r*lines+line)*slot),end=Math.max(start+1,Math.floor((r*lines+line+1)*slot)),middle=Math.floor((start+end-1)/2);
  // Stay inside this line's own slot, nearest its middle first, when the middle date is a gap.
  const index=Array.from({length:end-start},(_,i)=>start+i).sort((x,y)=>Math.abs(x-middle)-Math.abs(y-middle)).find(i=>at(points,i)!==null);
  if(index!==undefined)out.push({index,shift:0});
 }
 // Every slot was a gap: name the line at its latest observation instead of leaving it anonymous.
 if(!out.length)for(let i=length-1;i>=0;i--)if(at(points,i)!==null)return [{index:i,shift:0}];
 return out;
}

/** One marker per exact value. Rounded percentages can look alike without being tied. */
export function selectedPoints(series:readonly TrendSeries[],view:View,index:number){
 const groups=new Map<number,number[]>();
 series.forEach((s,i)=>{
  const value=at(s[view],index);
  if(value!==null)groups.set(value,[...(groups.get(value)??[]),i]);
 });
 return [...groups].map(([value,members])=>({value,members}));
}

/** Place the letter above or below a real point, with a short leader. Prefer
 * nearby dates with free space, reserving both guides and previous letters. */
function codeLayout(series:readonly TrendSeries[],view:View,step:number,height:number,max:number,guides:number[]){
 if(height<=0||!series.length)return [];
 const occupied:{x:number;y:number}[]=[];
 const pixels=height/max,reach=Math.ceil(10/step),length=series[0]?.[view].length??0;
 const repeats=Math.floor(step*length/(series.length*70));
 return series.flatMap((s,line)=>codePositions(s[view],line,series.length,repeats).map(spot=>{
  // A single date has no curve to follow. Fan the letters out at their
  // actual heights, leaving the central column for the selected markers.
  if(length===1){
   const slot=line-Math.floor(series.length/2);
   const shift=(slot<0?slot:slot+1)*Math.min(22,(step/2-10)/Math.ceil(series.length/2));
   return {line,index:0,shift,level:at(s[view],0)!};
  }
  let bestCost=Infinity,best={line,index:spot.index,shift:0,level:at(s[view],spot.index)!};
  // Even in week view, leave room to move past two consecutive guides.
  const radius=Math.max(2,Math.floor(28/step));
  for(let i=Math.max(0,spot.index-radius);i<=Math.min(length-1,spot.index+radius);i++){
   const value=at(s[view],i);
   if(value===null)continue;
   const x=i*step,anchor=value*pixels;
   const guidePenalty=guides.some(g=>Math.abs(x-g*step)<13)?200:0;
   const horizontalCost=guidePenalty+Math.abs(i-spot.index)*.8*step;
   if(horizontalCost>=bestCost)continue;
   // Include neighbouring segments under the 17px badge, not just the point at its centre.
   const bands=series.flatMap(other=>{
    const ys=other[view].slice(Math.max(0,i-reach),i+reach+1).map(p=>p.value).filter(finite);
    return ys.length?[[Math.min(...ys)*pixels-12,Math.max(...ys)*pixels+12]]:[];
   });
   for(const sign of [1,-1])for(let distance=15;distance<=height;distance+=4){
    const y=anchor+sign*distance;
    if(y<10||y>height-10)break;
    // Penalties in pixels prioritise distinct letters, then clear guides,
    // then clear lines. Crowded plots still get a best available position.
    const cost=distance+horizontalCost
     +(occupied.some(p=>Math.hypot(p.x-x,p.y-y)<21)?400:0)
     +(bands.some(([low,high])=>y>low&&y<high)?80:0);
    if(cost<bestCost){bestCost=cost;best={line,index:i,shift:0,level:y/pixels};}
    if(distance+horizontalCost>=bestCost)break;
   }
  }
  occupied.push({x:best.index*step,y:best.level*pixels});
  return best;
 }));
}

export function mayorTrendOption({series,dates,coverage,view,unit,full,selected,baseline,focus,width,height,hover,theme}:{
 series:readonly TrendSeries[];dates:readonly string[];coverage:readonly BucketCoverage[];view:View;unit:string;full:boolean;
 selected:number;baseline:number|null;focus:string|null;width:number;height:number;hover:boolean;theme:Theme;
}){
 const {muted,line,panel,fg,fontFamily}=theme,axis=trendAxis(series,view,full),left=56,right=20,plot=Math.max(1,width-left-right),dot=plot/dates.length<6?3:4;
 const grid={left,right,top:26,bottom:28},step=plot/dates.length;
 // Each guide names its date. Keep both labels whole, inside the canvas and in date order, however close they are.
 const labelHalf=32,labelOffset=(index:number)=>{
  const x=left+(index+.5)*step,inside=(center:number,room:number)=>Math.min(width-room,Math.max(room,center));
  if(baseline===null)return inside(x,labelHalf)-x;
  const other=left+((index===selected?baseline:selected)+.5)*step;
  if(Math.abs(inside(x,labelHalf)-inside(other,labelHalf))>=labelHalf*2)return inside(x,labelHalf)-x;
  return inside((x+other)/2,labelHalf*2)+(index===Math.min(selected,baseline)?-labelHalf:labelHalf)-x;
 };
 const guide=(index:number,label:string,type:'solid'|'dotted')=>({
  type:'line' as const,silent:true,z:1,animation:false,symbol:'circle',showSymbol:true,showAllSymbol:true,emphasis:{disabled:true},
  lineStyle:{width:1.5,type,color:type==='solid'?fg:muted},itemStyle:{color:'transparent'},tooltip:{show:false},
  data:[{value:[dates[index],0],symbolSize:0},{value:[dates[index],axis.max],symbolSize:1,
   label:{show:true,formatter:`${label} ${dates[index]!.slice(5)}`,position:'top' as const,offset:[labelOffset(index),0],
    color:type==='solid'?fg:muted,fontWeight:type==='solid'?'bold' as const:'normal' as const,fontSize:12}}],
 });
 const lines=series.flatMap(s=>{
  const dim=focus!==null&&focus!==s.name,strong=focus===s.name;
  return coverageSeries(s.name,s[view].map(p=>finite(p.value)?p.value:null),coverage,s.color).map((part,partIndex)=>({
   ...part,z:strong?4:2,symbolSize:dot,emphasis:{disabled:true},
   lineStyle:{...part.lineStyle,width:strong?3:part.lineStyle.width,opacity:dim?.2:1},itemStyle:{...part.itemStyle,opacity:dim?.2:1},
   // Incomplete dates are hollow as well as dashed.
   data:partIndex===0?part.data:part.data.map(p=>p!==null&&typeof p==='object'?{...p,symbolSize:dot+1,itemStyle:{color:panel,borderColor:s.color,borderWidth:1.5,opacity:dim?.2:1}}:p),
  }));
 });
 const marker={type:'line' as const,silent:true,symbol:'circle',showSymbol:true,showAllSymbol:true,emphasis:{disabled:true},tooltip:{show:false}};
 const guides=baseline===null?[selected]:[baseline,selected];
 const codes=codeLayout(series,view,step,height-grid.top-grid.bottom,axis.max,guides).map(({line,index,shift,level})=>{
  const s=series[line],dim=focus!==null&&focus!==s.name;
  return {...marker,z:focus===s.name?7:5,lineStyle:{color:s.color,width:1,opacity:dim?.25:1},
   data:[{value:[dates[index],at(s[view],index)],symbolSize:0},
    {value:[dates[index],level],symbolSize:17,symbolOffset:[shift,0],itemStyle:{color:panel,borderColor:s.color,borderWidth:1.5,opacity:dim?.35:1},
     label:{show:true,formatter:trendCode(line),position:'inside' as const,color:fg,fontSize:11,fontWeight:'bold' as const,opacity:dim?.45:1}}]};
 });
 const marks=selectedPoints(series,view,selected).map(({value,members})=>{
  const tied=members.length>1,active=members.find(i=>series[i].name===focus);
  const color=tied&&active===undefined?fg:series[active??members[0]].color;
  return {...marker,z:active!==undefined?10:tied?9:8,symbol:tied?'diamond':'circle',symbolSize:tied?12:9,
   itemStyle:{color,borderColor:panel,borderWidth:2,opacity:focus!==null&&active===undefined?.35:1},
   data:[[dates[selected],value]]};
 });
 return {
  animation:false,
  aria:{enabled:true,label:{description:`候選人${unit}${view==='raw'?'':'占比'}趨勢，${dates[0]}～${dates[dates.length-1]}`}},
  textStyle:{fontFamily,color:muted,fontSize:12},
  grid,
  tooltip:{trigger:'axis',showContent:hover,renderMode:'richText',confine:true,backgroundColor:panel,borderColor:line,textStyle:{color:fg,fontSize:12},axisPointer:{type:'line',lineStyle:{color:muted,type:'solid',width:1}},
   // The date's coverage first, then each candidate once: the plotted value leads, the other follows.
   formatter:(params:unknown)=>{
    const first=(Array.isArray(params)?params[0]:params) as {axisValue?:string;dataIndex?:number}|undefined,found=dates.indexOf(first?.axisValue??''),index=found>=0?found:first?.dataIndex??0;
    return [`${dates[index]??''}　${coverageLabel(coverage[index])}`,...series.map((s,i)=>{
     const raw=count(at(s.raw,index)),part=percent(at(s.share,index));
     return `${trendCode(i)} ${s.name}：${view==='raw'?`${raw}（${part}）`:`${part}（${raw}）`}${coverageTag(coverage[index])}`;
    })].join('\n');
   }},
  xAxis:{type:'category',data:[...dates],axisTick:{show:false},axisLabel:{hideOverlap:true,showMaxLabel:true,color:muted,formatter:(date:string)=>date.slice(5)},axisLine:{lineStyle:{color:line}}},
  yAxis:{type:'value',min:0,max:axis.max,interval:axis.interval,axisLabel:{color:muted,formatter:(v:number)=>view==='raw'?compact(v):`${Number(v.toFixed(1))}%`},splitLine:{lineStyle:{color:line}}},
  series:[...lines,...codes,...marks,...(baseline===null?[]:[guide(baseline,'比較','dotted')]),guide(selected,'選定','solid')],
 };
}
