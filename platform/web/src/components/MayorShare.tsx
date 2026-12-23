'use client';
import Link from 'next/link';
import {cityWindow,mayorDay} from './mayor-dates';
import {queryString} from '@/lib/query-string';
import {useSearchParams} from 'next/navigation';
import {useEffect,useRef,useState} from 'react';
import {mayorView,type View} from '@/lib/mayor-view';
import {cities} from '../../../shared/city-definitions';
import {chartTimeLabel} from '@/lib/chart-window';
import {compact,count,share as shareNumber} from '@/lib/format';
import {reportStyle as ui} from '@/lib/report-styles';
import type {ChartPoint} from './Charts';
import {coverageLabel,coverageSeries,coverageTag,incompleteCoverageNote,mayorCoverage} from '@/lib/bucket-coverage';

/** Bloc colours follow the Laravel mayor page palette (KMT blue, DPP green, TPP cyan, others purple). */
const BLOC_COLORS:Record<string,string>={blue:'#2563eb',green:'#16a34a',white:'#0891b2',other:'#7c3aed'};
const FALLBACK=['#2563eb','#16a34a','#64748b','#0891b2','#7c3aed','#be123c'];
/** Minor-party and independent candidates each get their own hue, kept clear of the party blues and greens. */
const OTHER_COLORS=['#7c3aed','#be123c','#b45309','#db2777','#64748b','#0d9488','#a16207'];
const MAYOR_TAGIDS='3,4,5,6';
type Series={name:string;unit:string;points:ChartPoint[]};

const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
/** Same-day share across the listed candidates; mirrors the API's `{candidate}：占比` columns.
 * Fails closed: if any candidate's value is missing that date, the denominator is unknown and
 * every share is null (a lone known candidate is never 100%). Recorded zeros stay; all-zero is 0. */
export function mayorShares(series:Series[]){
 const length=Math.max(0,...series.map(s=>s.points.length));
 return series.map(s=>({name:s.name,points:Array.from({length},(_,i)=>{
  const time=s.points[i]?.time??series.find(o=>o.points[i])?.points[i].time??'',values=series.map(other=>other.points[i]?.value);
  if(!values.every(finite))return {time,value:null};
  const total=(values as number[]).reduce((sum,v)=>sum+v,0);
  return {time,value:total>0.000001?(values[series.indexOf(s)] as number)/total*100:0};
 })}));
}
/** The trend chart's y-axis: raw volume unless the URL asks for share. */
type Search=Record<string,string|string[]|undefined>;
// Missing values read 「—」 as on every other report page.
const share=(value:number|null|undefined)=>{const text=shareNumber(value);return text==='—'?text:text+'%';};
export {MAYOR_EXPECTED_BUCKETS,coverageLabel,coverageSegments,mayorCoverage,type BucketCoverage} from '@/lib/bucket-coverage';

/** Mayor pages render this twice: the share chart right after the filters, and the candidate cards below it. */
type ShareProps={checked?:{from:string;to:string;latest?:string};part:'chart'|'candidates';city:string;series:Series[];search:Search;rows?:readonly Record<string,unknown>[]};
/** Reads the live URL, so the chart redraws as soon as replaceState changes view; needs a Suspense boundary. */
export function MayorShareLive(props:ShareProps){return <MayorShare {...props} view={mayorView(useSearchParams())}/>;}
export function MayorShare({part,city,series,search,rows,view,checked}:ShareProps&{view:View}){
 const blocs=cities[city]?.candidates??{},others=Object.keys(blocs).filter(name=>blocs[name]==='other'),color=(name:string,index:number)=>blocs[name]==='other'?OTHER_COLORS[others.indexOf(name)%OTHER_COLORS.length]!:BLOC_COLORS[blocs[name]??'']??FALLBACK[index%FALLBACK.length];
 const shares=mayorShares(series),dates=shares[0]?.points.map(p=>p.time)??[],coverage=mayorCoverage(rows,dates);
 // Latest date on which any candidate has a share; a missing candidate there stays —.
 const lastIndex=(()=>{for(let i=dates.length-1;i>=0;i--)if(shares.some(s=>s.points[i]?.value!==null))return i;return -1;})();
 const last=lastIndex<0?undefined:{index:lastIndex},one=(key:string)=>{const value=search[key];return Array.isArray(value)?value[0]:value;};
 const lastCoverage=last?coverage[last.index]:undefined;
 // 原始量 is the default; 占比 is kept in the URL (view=share) so city, period and metric links carry it.
 // The choice lives in the URL; replaceState updates it (and useSearchParams) at once, without a server round trip,
 // so the city, period and metric links carry it before the user can click them.
 const ref=useRef<HTMLDivElement>(null),[failed,setFailed]=useState(false);
 const pickView=(next:'share'|'raw')=>{const query=new URLSearchParams(window.location.search);if(next==='share')query.set('view','share');else query.delete('view');const text=query.toString();window.history.replaceState(null,'',`${window.location.pathname}${text?'?'+text:''}`);};
 const unit=series[0]?.unit??'',raw=view==='raw',plotted=raw?series:shares;
 const rawObserved=series.some(s=>s.points.some(p=>finite(p.value)));
 const observed=raw?rawObserved:Boolean(last);
 const metric=METRICS.find(([,label])=>label===unit)?.[0]??one('type');
 const query={...search,type:metric,view:view==='share'?'share':undefined};
 useEffect(()=>{if(part!=='chart'||!dates.length||!observed)return;let disposed=false,chart:import('@/lib/echarts').ECharts|undefined,resize:ResizeObserver|undefined,observer:MutationObserver|undefined;
  async function load(){const echarts=await import('@/lib/echarts');if(disposed||!ref.current)return;chart=echarts.init(ref.current,undefined,{renderer:'svg'});
   const render=()=>{const style=getComputedStyle(document.documentElement),muted=style.getPropertyValue('--muted').trim(),line=style.getPropertyValue('--line').trim(),panel=style.getPropertyValue('--panel').trim(),fg=style.getPropertyValue('--foreground').trim();
    chart?.setOption({animation:false,aria:{enabled:true,label:{description:`候選人${raw?unit:'媒體聲量占比'}趨勢，${dates[0]}～${dates[dates.length-1]}`}},textStyle:{fontFamily:style.fontFamily,color:muted,fontSize:12},
     legend:{type:'scroll',left:0,right:0,top:0,textStyle:{color:muted,fontSize:12}},grid:{left:56,right:24,top:40,bottom:32},
     // Plain-text tooltip: the date's coverage first, then every candidate's share or raw value once (both line parts share one name).
     tooltip:{trigger:'axis',renderMode:'richText',confine:true,backgroundColor:panel,borderColor:line,textStyle:{color:fg,fontSize:12},
      formatter:(params:unknown)=>{const index=(Array.isArray(params)?params[0]:params as {dataIndex?:number})?.dataIndex??0;return [`${dates[index]??''}　${coverageLabel(coverage[index])}`,...plotted.map(s=>`${s.name}：${raw?count(s.points[index]?.value):share(s.points[index]?.value)}${coverageTag(coverage[index])}`)].join('\n');}},
     xAxis:{type:'category',data:dates.map(chartTimeLabel),axisLabel:{hideOverlap:true,color:muted},axisLine:{lineStyle:{color:line}}},
     yAxis:raw?{type:'value',min:0,axisLabel:{color:muted,formatter:(v:number)=>compact(v)},splitLine:{lineStyle:{color:line}}}:{type:'value',min:0,max:100,axisLabel:{color:muted,formatter:(v:number)=>v.toFixed(1)+'%'},splitLine:{lineStyle:{color:line}}},
     series:plotted.flatMap((s,i)=>coverageSeries(s.name,s.points.map(p=>p.value),coverage,color(s.name,i)))},true);};
   render();resize=new ResizeObserver(()=>chart?.resize());resize.observe(ref.current);observer=new MutationObserver(render);observer.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
  }
  void load().catch(()=>{if(!disposed)setFailed(true);});return()=>{disposed=true;resize?.disconnect();observer?.disconnect();chart?.dispose();};
 },[part,view,JSON.stringify(series),JSON.stringify(coverage),city]);
 if(!dates.length)return null;
 const partialNote=incompleteCoverageNote(coverage);
 const partial=coverage.filter(c=>c.status==='partial').length;
 const unknown=coverage.filter(c=>c.status==='unknown').length;
 const gaps=[partial&&`${partial} 天來源未完整`,unknown&&`${unknown} 天未提供涵蓋數`].filter(Boolean).join('、');
 const end=dates[dates.length-1],period=dates.length===1?end:`${dates[0]}～${end}`;
 const wider=[30,90,366].find(days=>days>dates.length+(checked&&!checked.latest?30:0));
 const start=wider?mayorDay(end,1-wider):undefined;
 const previousAnchor=checked&&!checked.latest&&dates.length<=30?checked.from:dates[0];
 const previousStart=mayorDay(previousAnchor,-dates.length),previousEnd=mayorDay(previousAnchor,-1);
 if(part==='chart')return <figure className={ui.panel+' mx-0 mt-4 mb-5'} aria-label={raw?`候選人${unit}趨勢`:"候選人媒體聲量占比趨勢"}>
   <figcaption className="space-y-1"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-base font-semibold">{raw?`${unit}趨勢`:'媒體聲量占比趨勢'} <span className="text-sm font-normal text-zinc-500">{period}</span></h2>
    {rawObserved&&<div className="inline-flex rounded-md bg-zinc-100 p-0.5 text-sm dark:bg-zinc-800" role="group" aria-label="縱軸">{([['raw','原始量'],['share','占比']] as const).map(([key,label])=><button type="button" key={key} aria-pressed={view===key} onClick={()=>pickView(key)} className={'rounded px-2.5 py-1 '+(view===key?'bg-white font-medium shadow-sm dark:bg-zinc-700':'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100')}>{label}</button>)}</div>}</div>
    {!rawObserved&&<div className="space-y-2 py-2 text-sm">
     <p role="status" className="font-semibold">所選 {dates.length} 天的{unit}沒有可繪製的觀測值，無法計算占比。</p>
     {checked?.latest
      ? <Link className={ui.primary+" flex-wrap gap-x-2 tabular-nums"} href={cityWindow(city,query,checked.from,checked.to)} prefetch={false}>
         <span>{checked.latest} 有七日趨勢值</span><span>{checked.from} 至 {checked.to}</span>
        </Link>
      : <p className="text-zinc-600 dark:text-zinc-300">{checked
          ? checked.from+" 至 "+checked.to+" 也沒有七日趨勢值。可試查其他期間，或查看個人單日來源。"
          : "可試查其他期間，或從下方人名查看單日來源。其他日期也可能缺少資料。"}</p>}
     <nav aria-label="改查其他期間" className="flex flex-wrap gap-2">
      {start&&wider&&<Link className={ui.button} prefetch={false} href={cityWindow(city,query,start,end)}>試查 {wider} 天（{start} 至 {end}）</Link>}
      {previousStart&&previousEnd&&dates.length>1&&previousStart!==checked?.from&&<Link className={ui.button} prefetch={false} href={cityWindow(city,query,previousStart,previousEnd)}>
       {previousAnchor===dates[0]?'查前一期':'試查更早期間'}（{previousStart} 至 {previousEnd}）
      </Link>}
     </nav>
    </div>}
    {/* Only gaps are flagged here; full coverage and the seven-day window are explained in the method block. */}
    {partialNote&&<div className="space-y-1 text-xs leading-5 text-amber-900 dark:text-amber-200" data-coverage-disclosure>
     <p>{observed&&`趨勢圖共 ${dates.length} 天，`}{gaps}。{observed&&'虛線不宜與完整觀測直接比較。'}缺漏不補零，也不代表聲量下降。</p>
     <details>
      <summary className="cursor-pointer py-1">查看各日期的來源涵蓋與計算限制</summary>
      <p className="[overflow-wrap:anywhere]">{partialNote}</p>
     </details>
    </div>}
   </figcaption>
   {!rawObserved?null:!observed?<div className="my-3 space-y-2 text-sm">
    <p role="status">本期每天都缺少部分人選的數值，無法計算占比。</p>
    <button type="button" className={ui.button} onClick={()=>pickView('raw')}>查看已有的原始量</button>
   </div>:failed?<p className="py-8 text-center text-sm text-zinc-500">圖表載入失敗，請參考下方數值表格。</p>:<div ref={ref} role="img" aria-label={`候選人${raw?unit:'媒體聲量占比'}趨勢，${period}。${partialNote??'各日期涵蓋完整。'}`} className="h-80 w-full lg:h-[28rem]"/>}
  </figure>;
 const personHref=(name:string)=>`/mayor/cities/${encodeURIComponent(city)}/people/${encodeURIComponent(name)}`;
 // The keyword comparison accepts at most 90 inclusive days. Make a shorter
 // destination explicit, keeping the city report's actual end date.
 const trendLabel=dates.length>90?'末 90 天關鍵字趨勢':'關鍵字趨勢';
 const trendHref=(name:string)=>'/tags/compare'+queryString({
  tagid:MAYOR_TAGIDS,tags:name,type:metric,from:dates.at(-90)??dates[0],to:end,
  days:Number(one('days'))<=90?one('days'):undefined,
 });
 if(!rawObserved)return <section aria-label="人物查詢" className="text-sm">
  <h2 className="font-semibold">人物查詢 <span className="font-normal text-zinc-600 dark:text-zinc-300">本期無法選定占比日</span></h2>
  <ul className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{series.map(s=>
   <li key={s.name} className="flex flex-wrap items-center gap-2 rounded-lg border border-(--line) px-3 py-2">
    <Link className="mr-auto font-semibold hover:underline" href={personHref(s.name)+queryString({type:metric})} prefetch={false}>{s.name}</Link>
    <Link className={cardAction} href={personHref(s.name)+'/days/'+end+queryString({type:metric})} prefetch={false}
     aria-label={`${end.slice(5).replace('-','/')} 每日觀測，${s.name}，${end}`}>{end.slice(5).replace('-','/')} 每日觀測</Link>
    <Link className={cardAction} href={trendHref(s.name)} prefetch={false} aria-label={s.name+trendLabel}>{trendLabel}</Link>
   </li>)}</ul>
 </section>;
 return <section className="space-y-3" aria-label="候選人媒體聲量占比">
  <p role="status" className={`inline-flex rounded-full px-2.5 py-0.5 text-xs ${lastCoverage?.status==='complete'||lastCoverage?.status==='provisional'?'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300':'bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-200'}`}>{last?<>{dates[last.index]} 人選占比 · {coverageLabel(lastCoverage)}</>:'本期沒有一天具備所有人選的數值。下方「—」表示無法選定占比日。'}</p>
  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{series.map((s,i)=>{
   const person=personHref(s.name)+(dates.length===1?'/days/'+end:'')+queryString({type:metric});
   return <article key={s.name} className={ui.panel+' space-y-3'}>
    <div className="flex items-center justify-between"><Link className="font-semibold hover:underline" href={person}>{s.name}</Link><span className="size-2.5 rounded-full" style={{background:color(s.name,i)}} aria-hidden="true"/></div>
    <div className="grid grid-cols-2 gap-2"><div><strong className="block text-lg tabular-nums">{share(last?shares[i].points[last.index].value:null)}</strong><small className="text-xs text-zinc-500">媒體聲量占比{lastCoverage && coverageTag(lastCoverage)}</small></div>
     <div><strong className="block text-lg tabular-nums">{last&&s.points[last.index]?.value!==null&&s.points[last.index]?.value!==undefined?count(s.points[last.index].value!):'—'}</strong><small className="text-xs text-zinc-500">近 7 日{s.unit}</small></div></div>
    <div className="flex flex-wrap gap-2 text-sm"><Link className={cardAction} href={person}>每日儀表板</Link>
     <Link className={cardAction} href={trendHref(s.name)}>{trendLabel}</Link></div>
   </article>;})}</div>
 </section>;
}

/** Region grouping and quick ranges from the Laravel mayor page. */
const REGIONS:[string,string[]][]=[['北部',['taipei','newtaipei','taoyuan','keelung','hsinchu','hsinchucounty','yilan']],['中部',['taichung','miaoli','changhua','nantou','yunlin']],['南部',['tainan','kaohsiung','chiayi','chiayicity','pingtung']],['東部',['hualien','taitung']],['離島',['penghu','kinmen','lienchiang']]];
const PERIODS:[number,string][]=[[7,'一週'],[10,'十天'],[30,'一個月'],[60,'兩個月'],[90,'一季']];
const METRICS:[string,string][]=[['tags_views','觀看引用'],['tags_video','影片引用'],['tags_result','重要度']];
// Same field and button styles as the other report forms (reportStyle), one touch-target height for every control in the row.
const dateInput=ui.input.replace('min-h-11','min-h-9')+' px-2';
const cardAction='inline-flex min-h-9 items-center rounded-md border border-zinc-300 px-2.5 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800';

type SwitcherProps={city:string;search:Search;from?:string;to?:string};
export function MayorSwitcherLive(props:SwitcherProps){return <MayorSwitcher {...props} view={mayorView(useSearchParams())}/>;}
export function MayorSwitcher({city,search,from,to,view}:SwitcherProps&{view:View}){
 const one=(key:string)=>{const value=search[key];return Array.isArray(value)?value[0]:value;},shareView=view==='share';
 const href=(key:string,params:Record<string,string|undefined>)=>{const query=new URLSearchParams();if(shareView)params={...params,view:'share'};for(const [k,v] of Object.entries(params))if(v)query.set(k,v);const text=query.toString();return `/mayor/cities/${encodeURIComponent(key)}${text?'?'+text:''}`;};
 const type=one('type'),days=one('days'),explicit=Boolean(one('from')||one('to')||one('today'));
 const base='inline-flex min-h-9 items-center rounded-md px-2.5 text-sm',idle=base+' text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800',active=base+' bg-brand-50 font-semibold text-brand-800 dark:bg-brand-950 dark:text-brand-200';
 const chip=(on:boolean,label:string,to:string)=><Link key={to+label} href={to} aria-current={on?'page':undefined} className={on?active:idle}>{label}</Link>;
 const cityNav=(className:string)=><nav aria-label="縣市" className={'grid gap-2 sm:grid-cols-2 lg:grid-cols-5 '+className}>{REGIONS.map(([label,keys])=><div key={label} className="px-1 py-1"><p className="mb-1 px-1 text-xs font-semibold text-zinc-500">{label}</p><div className="flex flex-wrap gap-1">{keys.filter(key=>cities[key]).map(key=>chip(key===city,cities[key].label,href(key,{type,days,from:one('from'),to:one('to'),today:one('today')})))}</div></div>)}</nav>;
 return <div className="space-y-3">
  {from&&from===to&&<nav aria-label="切換縣市觀測日期" className="flex flex-wrap items-center gap-2 text-sm">
   {[-1,1].map(delta=>{
    const date=mayorDay(from,delta);
    return date&&<Link key={delta} className={ui.button} prefetch={false}
     href={cityWindow(city,{...search,view:shareView?'share':undefined},date,date)}>
     {delta<0?'前一日':'後一日'} {date}
    </Link>;
   })}
  </nav>}
  <details className="group"><summary className={ui.button+' cursor-pointer list-none gap-1.5'}>
   縣市：{cities[city]?.label??city}<span className="text-xs text-zinc-600 dark:text-zinc-300">切換縣市</span>
   <span aria-hidden="true" className="text-zinc-500 group-open:rotate-180">▾</span>
  </summary>{cityNav('mt-2')}</details>
  <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
   <nav aria-label="日期範圍" className="flex flex-wrap gap-1">{PERIODS.map(([value,label])=>chip(!explicit&&Number(days||30)===value,label,href(city,{type,days:String(value)})))}</nav>
   <nav aria-label="指標" className="flex flex-wrap items-center gap-1 border-zinc-300 sm:border-l sm:pl-4 dark:border-zinc-700">{METRICS.map(([value,label])=>chip((type||'tags_views')===value,label,href(city,{type:value,days,from:one('from'),to:one('to'),today:one('today')})))}
    <a href="#mayor-metrics" className="ml-1 whitespace-nowrap text-sm text-brand-700 hover:underline dark:text-brand-400">指標說明 ⓘ</a></nav>
   {/* The custom range replaces the generic filter form, whose metric and day-count fields repeated the chips. */}
   <form key={`${type}|${from}|${to}`} action={`/mayor/cities/${encodeURIComponent(city)}`} aria-label="自訂日期範圍" className="flex flex-wrap items-end gap-2 border-zinc-300 text-sm sm:border-l sm:pl-4 dark:border-zinc-700">
    {type&&<input type="hidden" name="type" value={type}/>}
    {shareView&&<input type="hidden" name="view" value="share"/>}
    <fieldset className="min-w-0 max-sm:w-full"><legend className="mb-1 text-[13px] text-zinc-600 dark:text-zinc-400">自訂日期（台北時間，格式依裝置）</legend>
    <div className="grid grid-cols-2 gap-2 max-[360px]:grid-cols-1 [&_input]:min-w-0">
    <label className={ui.label}>開始日期
    <input type="date" name="from" defaultValue={from} aria-label="開始日期" className={dateInput}/>
    </label><label className={ui.label}>結束日期
    <input type="date" name="to" defaultValue={to} aria-label="結束日期" className={dateInput}/></label></div></fieldset>
    <button className={ui.primary.replace('min-h-11','min-h-9').replace('px-4','px-3')}>套用</button>
   </form>
  </div>
 </div>;
}
