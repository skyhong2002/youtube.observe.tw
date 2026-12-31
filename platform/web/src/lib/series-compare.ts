import type {ReportSeries} from './report-contract';
import {clockTime,taipeiCalendarDate} from './format';

/** Categorical line colours for comparing terms on one axis, in fixed slot order (never cycled).
 * Light and dark are the same eight hues stepped for each surface; validated for adjacent-pair
 * colour-vision separation on white and on the dark panel (#18181b). Light-mode aqua, yellow and
 * magenta sit under 3:1 against white, so the chart always ships with a legend, a tooltip naming
 * every term and the report's value table. */
export const COMPARE_COLORS={
 light:['#2a78d6','#eb6834','#1baf7a','#eda100','#e87ba4','#008300','#6250d6','#e34948'],
 dark:['#3987e5','#d95926','#199e70','#c98500','#d55181','#008300','#9085e9','#e66767'],
} as const;
export const COMPARE_MAX_SERIES=COMPARE_COLORS.light.length;
/** Camp names keep their political colour on every chart (藍／白／綠／紅), validated as a set with
 * the dataviz palette checker in both modes; no FAIL, the red–green CVD WARN is relieved by the
 * legend, the end labels and the value table. */
export const CAMP_COLORS:Record<string,{light:string;dark:string}>={
 泛藍:{light:'#2a78d6',dark:'#3987e5'},泛白:{light:'#eda100',dark:'#c98500'},泛綠:{light:'#008300',dark:'#008300'},泛紅:{light:'#e34948',dark:'#e0405a'},
};
// A media report has up to 24 outlets, and an hourly matrix up to 90 dates.
const strokes=[
 {line:'solid',symbol:'circle'}, {line:'dashed',symbol:'triangle'},
 {line:'dotted',symbol:'rect'}, {line:[10,4,2,4],symbol:'diamond'},
 {line:[6,3],symbol:'roundRect'}, {line:[12,3],symbol:'triangle'},
 {line:[4,4],symbol:'diamond'}, {line:[8,3,2,3],symbol:'circle'},
 {line:[12,4,4,4],symbol:'rect'}, {line:[6,2,2,2],symbol:'triangle'},
 {line:[8,4,2,4,2,4],symbol:'diamond'}, {line:[4,2],symbol:'circle'},
];
export const COMPARE_MAX_ENCODED=COMPARE_MAX_SERIES*strokes.length;
export function compareStyle(name:string,index:number,theme:'light'|'dark'){
 const pass=Math.floor(index/COMPARE_MAX_SERIES);
 return {color:CAMP_COLORS[name]?.[theme]??COMPARE_COLORS[theme][index%COMPARE_MAX_SERIES]!,...strokes[pass]!};
}

export function compareOnOneAxis(series:ReportSeries[], byHour=false){
 const first=series[0];
 if(!first?.points.length || series.length<2 || series.length>COMPARE_MAX_ENCODED ||
    new Set(series.map(s=>s.name)).size!==series.length)return false;
 // Only the date matrix compares different days at the same Taipei wall-clock hour.
 const axis=first.points.map(p=>byHour?clockTime(p.time):p.time);
 if(new Set(axis).size!==axis.length)return false;
 return series.every(s=>s.unit===first.unit && s.points.length===axis.length && s.points.every((p,i)=>
  byHour ? p.time.includes('T') && taipeiCalendarDate(p.time)===s.name && clockTime(p.time)===axis[i] : p.time===axis[i]));
}

type Comparison={heading:string;series:ReportSeries[]};
/** The API labels keyword lines as group／term. Split only the first separator on
 * these reports: the term itself can contain ／. Keep raw labels in the source tables. */
export function reportComparisons(path:string,series:ReportSeries[]):Comparison[]{
 const hourly=path.endsWith('/hours');
 const heading=path==='/live/trends/daily'?'每日趨勢':hourly?'逐時趨勢':'趨勢比較';
 const byTerm=new Map<string,ReportSeries[]>();
 if(/^\/(?:keywords\/[^/]+\/(?:groups|live)\/trends|groups\/[^/]+\/live)$/.test(path)){
  for(const s of series){
   const split=s.name.indexOf('／');
   if(split<1){byTerm.clear();break;}
   const term=s.name.slice(split+1), lines=byTerm.get(term)??[];
   lines.push({...s,name:s.name.slice(0,split)});
   byTerm.set(term,lines);
  }
 }
 // A group of terms gets one comparison per term. If there is only one
 // category, the terms themselves can be compared on a single chart.
 if(byTerm.size && [...byTerm.values()].some(lines=>lines.length>1)){
  return Array.from(byTerm,([term,lines])=>({heading:byTerm.size===1&&path.startsWith('/keywords/')?heading:term,series:lines}));
 }

 return [{heading,series}];
}

/** Each series' percentage of the visible total per date (a 100% stacked view of an additive
 * metric such as camp view sums). A date is a gap for every series unless all visible series were
 * observed on it, so a missing camp never inflates the others; a zero total is also a gap. Hidden
 * series stay null and do not count toward the total. */
export function shareSeries(values:readonly (readonly (number|null|undefined)[])[],visible:readonly boolean[]=values.map(()=>true)):(number|null)[][]{
 const length=values.reduce((max,row)=>Math.max(max,row.length),0);
 const out=values.map(()=>Array<number|null>(length).fill(null));
 for(let i=0;i<length;i++){
  let total=0,complete=true;
  values.forEach((row,s)=>{if(!visible[s])return;const v=row[i];if(v==null||!Number.isFinite(v)||v<0)complete=false;else total+=v;});
  if(!complete||total<=0)continue;
  values.forEach((row,s)=>{if(visible[s])out[s]![i]=row[i]!/total*100;});
 }
 return out;
}
