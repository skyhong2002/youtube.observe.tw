'use client';
import Link from 'next/link';
import {cityWindow,mayorDay} from './mayor-dates';
import {queryString} from '@/lib/query-string';
import {useSearchParams} from 'next/navigation';
import {mayorView,searchView,type View} from '@/lib/mayor-view';
import {cities} from '../../../shared/city-definitions';
import {CodeBadge,MayorTrend} from './MayorTrend';
import {cardDay,trendCode,type TrendSeries} from './mayor-trend';
import {useSelectedDay} from './mayor-selected-day';
import {count,share as shareNumber} from '@/lib/format';
import {Trials} from './Trials';
import {reportStyle as ui} from '@/lib/report-styles';
import type {otherCity} from '@/lib/report-recovery';
import type {ReportData} from '@/lib/report-contract';
import {StoredPeriod} from './StoredPeriod';
import {storedPeriod} from '@/lib/stored-period';
import type {ChartPoint} from './Charts';
import {coverageLabel,coverageTag,incompleteCoverageNote,mayorCoverage,type BucketCoverage} from '@/lib/bucket-coverage';

/** Bloc colours follow the Laravel mayor page palette (KMT blue, DPP green, TPP cyan, others purple). */
const BLOC_COLORS:Record<string,string>={blue:'#2563eb',green:'#16a34a',white:'#0891b2',other:'#7c3aed'};
const FALLBACK=['#2563eb','#16a34a','#64748b','#0891b2','#7c3aed','#be123c'];
/** Minor-party and independent candidates each get their own hue, kept clear of the party blues and greens;
 * all reach 3:1 on both panels. No order of these separates six lines for every reader, so the chart also
 * writes each line's code (MayorTrend). */
const OTHER_COLORS=['#7c3aed','#e11d48','#b45309','#64748b','#db2777','#0d9488','#a16207'];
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
type ShareProps={stored?:ReportData['storedDates'];checked?:Awaited<ReturnType<typeof otherCity>>;part:'chart'|'candidates';city:string;series:Series[];search:Search;rows?:readonly Record<string,unknown>[]};
/** Reads the live URL, so the chart redraws as soon as replaceState changes view; needs a Suspense boundary. */
function useMayorView(search:Search){
 const params=useSearchParams();
 return params?mayorView(params):searchView(search);
}
export function MayorShareLive(props:ShareProps){return <MayorShare {...props} view={useMayorView(props.search)}/>;}
export function MayorShare({part,city,series,search,rows,view,checked,stored}:ShareProps&{view:View}){
 const blocs=cities[city]?.candidates??{},others=Object.keys(blocs).filter(name=>blocs[name]==='other'),color=(name:string,index:number)=>blocs[name]==='other'?OTHER_COLORS[others.indexOf(name)%OTHER_COLORS.length]!:BLOC_COLORS[blocs[name]??'']??FALLBACK[index%FALLBACK.length];
 const shares=mayorShares(series),dates=shares[0]?.points.map(p=>p.time)??[],coverage=mayorCoverage(rows,dates,Number(search.window??7));
 const one=(key:string)=>{const value=search[key];return Array.isArray(value)?value[0]:value;};
 // 原始量 is the default; 占比 is kept in the URL (view=share) so city, period and metric links carry it.
 // The choice lives in the URL; replaceState updates it (and useSearchParams) at once, without a server round trip,
 // so the city, period and metric links carry it before the user can click them.
 const pickView=(next:'share'|'raw')=>{const query=new URLSearchParams(window.location.search);if(next==='share')query.set('view','share');else query.delete('view');const text=query.toString();window.history.replaceState(null,'',`${window.location.pathname}${text?'?'+text:''}`);};
 const unit=series[0]?.unit??'',raw=view==='raw';
 const rawObserved=series.some(s=>s.points.some(p=>finite(p.value)));
 const observed=raw?rawObserved:shares.some(s=>s.points.some(p=>p.value!==null));
 const answer=dates.length?storedPeriod(stored,dates[0]!,dates.at(-1)!):undefined,settled=answer==='none'||Boolean(answer&&!answer.inside);
 const metric=METRICS.find(([,label])=>label===unit)?.[0]??one('type');
 const query={...search,type:metric,view:view==='share'?'share':undefined};
 if(!dates.length)return null;
 const partialNote=incompleteCoverageNote(coverage);
 const partial=coverage.filter(c=>c.status==='partial').length;
 const unknown=coverage.filter(c=>c.status==='unknown').length;
 const gaps=[partial&&`${partial} 天來源未完整`,unknown&&`${unknown} 天未提供涵蓋數`].filter(Boolean).join('、');
 const end=dates[dates.length-1],period=dates.length===1?end:`${dates[0]}～${end}`;
 // otherCity requests the contiguous range immediately before this one. Count
 // dates outside both requests, even when the earlier result was inconclusive.
 const previousAnchor=checked?.from??dates[0];
 const requestedDays=1+(Date.parse(end)-Date.parse(previousAnchor))/86400000;
 const wider=[30,90,366].find(days=>days>requestedDays);
 const start=wider?mayorDay(end,1-wider):undefined;
 const previousStart=mayorDay(previousAnchor,-dates.length),previousEnd=mayorDay(previousAnchor,-1);
 const people=series.map((s,i):TrendSeries=>({name:s.name,color:color(s.name,i),raw:dates.map((time,k)=>({time,value:s.points[k]?.value??null})),share:shares[i]!.points}));
 if(part==='chart')return <figure className={ui.panel+' mx-0 mt-4 mb-5'} aria-label={raw?`候選人${unit}趨勢`:`候選人${unit}占比趨勢`}>
   <figcaption className="space-y-1"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-base font-semibold">{raw?`${unit}趨勢`:`${unit}占比趨勢`} <span className="inline-block text-sm font-normal text-zinc-600 dark:text-zinc-300">{period}</span></h2>
    {rawObserved&&<div className="inline-flex rounded-md bg-zinc-100 p-0.5 text-sm dark:bg-zinc-800" role="group" aria-label="縱軸">{([['raw','原始量'],['share','占比']] as const).map(([key,label])=><button type="button" key={key} aria-pressed={view===key} onClick={()=>pickView(key)} className={'rounded px-2.5 py-1 max-sm:min-h-10 '+(view===key?'bg-white font-medium shadow-sm dark:bg-zinc-700':'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100')}>{label}</button>)}</div>}</div>
    {!rawObserved&&<div className="pt-2 text-sm leading-relaxed tabular-nums">
     <div className="min-w-0 space-y-1.5">
      <p role="status" className="font-semibold">所選 {dates.length} 天的{unit}沒有可繪製的觀測值，無法計算占比。</p>
      <StoredPeriod metric={unit} dates={stored} from={dates[0]!} to={end!} checked={Boolean(checked?.evidence)} href={(from,to)=>cityWindow(city,query,from,to)}/>
      {checked&&(checked.evidence||!settled)&&<p className={checked.empty?'font-medium':'text-zinc-600 dark:text-zinc-300'}>{checked.note}</p>}
      {!settled&&!checked?.evidence&&!checked?.empty&&<p className="font-medium">{checked?"尚未確認其他期間有資料。":"尚未查詢其他期間，其他日期也可能缺少資料。"}</p>}
      {checked && !checked.empty && (checked.evidence||!settled) &&
       <Link className={(checked.evidence?ui.primary:ui.button)+" max-w-full flex-wrap gap-x-2 [overflow-wrap:anywhere]"} href={cityWindow(city,query,checked.from,checked.to)} prefetch={false}>
        <span>{checked.evidence??"重新查詢"}</span><span>{checked.from} 至 {checked.to}</span>
       </Link>}
     </div>
     {!settled&&(previousStart&&previousEnd&&dates.length>1||start)&&<Trials>
      {previousStart&&previousEnd&&dates.length>1&&<Link className={ui.button+' flex-col'} prefetch={false} href={cityWindow(city,query,previousStart,previousEnd)}>
       <span>{checked?'試查更早期間':'試查前一期'} · {dates.length} 天全未查</span>
       <span className="text-[13px] font-normal">{previousStart} 至 {previousEnd}</span>
      </Link>}
      {start&&wider&&<Link className={ui.button+' flex-col'} prefetch={false} href={cityWindow(city,query,start,end)}>
       <span>試查 {wider} 天 · 含未查日期 {wider-requestedDays} 天</span>
       <span className="text-[13px] font-normal">{start} 至 {end}</span>
      </Link>}
     </Trials>}
    </div>}
    {/* Only gaps are flagged here; MayorTrend states the selected window and unit beside the chart. */}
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
   </div>:<MayorTrend averaged={search.aggregation==='avg'} view={view} unit={unit} dates={dates} coverage={coverage}
    label={`候選人${unit}${raw?'':'占比'}趨勢，${period}。${partialNote??'各日期涵蓋完整。'}`}
    series={people}/>}
  </figure>;
 const personHref=(name:string)=>`/mayor/cities/${encodeURIComponent(city)}/people/${encodeURIComponent(name)}`;
 // The keyword comparison accepts at most 90 inclusive days. Make a shorter
 // destination explicit, keeping the city report's actual end date.
 const trendLabel=dates.length>90?'末 90 天關鍵字趨勢':'關鍵字趨勢';
 const trendHref=(name:string)=>'/tags/compare'+queryString({
  tagid:MAYOR_TAGIDS,tags:name,type:metric,window:one('window'),aggregation:one('aggregation'),from:dates.at(-90)??dates[0],to:end,
  days:Number(one('days'))<=90?one('days'):undefined,
 });
 if(!rawObserved)return <section aria-label="人物查詢" className="text-sm">
  <h2 className="font-semibold">人物查詢 <span className="font-normal text-zinc-600 dark:text-zinc-300">本期無觀測值</span></h2>
  <ul className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{series.map(s=>
   <li key={s.name} className="flex flex-wrap items-center gap-2 rounded-lg border border-(--line) px-3 py-2">
    <Link className="mr-auto font-semibold hover:underline" href={personHref(s.name)+queryString({type:metric})} prefetch={false}>{s.name}</Link>
    <Link className={cardAction} href={trendHref(s.name)} prefetch={false} aria-label={s.name+trendLabel}>{trendLabel}</Link>
   </li>)}</ul>
  {/* The whole period was read without a value, so its last day is no lead: keep it reachable, not prominent. */}
  <div className="mt-2 tabular-nums"><Trials label="每日觀測" summary={end+' 每日觀測（本期無觀測值）'}>{series.map(s=>
   <Link key={s.name} className="inline-flex min-h-11 items-center px-2 text-zinc-600 underline underline-offset-4 dark:text-zinc-300" prefetch={false}
    href={personHref(s.name)+'/days/'+end+queryString({type:metric})} aria-label={`${s.name}，${end} 每日觀測，本期無觀測值`}>{s.name}</Link>)}</Trials></div>
 </section>;
 return <MayorCards averaged={search.aggregation==='avg'} people={people} dates={dates} coverage={coverage} view={view} unit={unit} trendLabel={trendLabel} trendHref={trendHref}
  personHref={(name,day)=>personHref(name)+(day||dates.length===1?'/days/'+(day??end):'')+queryString({type:metric})}/>;
}

type CardsProps={averaged:boolean;people:TrendSeries[];dates:string[];coverage:BucketCoverage[];view:View;unit:string;trendLabel:string;trendHref:(name:string)=>string;personHref:(name:string,day?:string)=>string};
/** The cards follow the chart's selected date. Each card also states its date and line code, since on
 * a phone it is read alone, far from both the chart and the line above the cards. */
function MayorCards({averaged,people,dates,coverage,view,unit,trendLabel,trendHref,personHref}:CardsProps){
 // The chart's own phone readings already give both values for this date; the cards then keep the two links.
 const repeated=' max-lg:hidden';
 const {index,newest,linked,standing}=cardDay(dates,people,view,useSelectedDay()),date=dates[index],covered=coverage[index];
 const full=covered?.status==='complete'||covered?.status==='provisional',comparable=people.some(p=>finite(p.share[index]?.value));
 return <section className="space-y-3" aria-label={`候選人${unit}占比`}>
  {/* Not a live region: the chart's own status already announces each date change. */}
  <p className={`w-fit max-w-full rounded-lg px-2.5 py-1 text-xs leading-5 tabular-nums ${full?'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300':'bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-200'}`}>
   <strong className="font-semibold">{standing} {date} 人選占比</strong> · {coverageLabel(covered)}
   {!comparable&&'。缺少部分人選的數值，無法計算占比'}
   {index!==newest&&<span className="block">本期最新為 {dates[newest]}{linked&&'，可在上方趨勢圖改選日期'}。</span>}
  </p>
  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{people.map((p,i)=>
   <article key={p.name} className={ui.panel+' space-y-3'+(linked?' max-lg:flex max-lg:flex-wrap max-lg:items-center max-lg:justify-between max-lg:gap-2 max-lg:space-y-0 max-lg:py-2.5':'')}>
    <div>
     <div className="flex items-start gap-2"><CodeBadge code={trendCode(i)} color={p.color}/><span className="sr-only">圖上代號 {trendCode(i)}</span>
      <Link className="min-w-0 font-semibold [overflow-wrap:anywhere] hover:underline" href={personHref(p.name)}>{p.name}</Link></div>
     <p className={'mt-1 text-xs text-zinc-600 tabular-nums dark:text-zinc-300'+(linked?repeated:'')}>資料日 {date}（{standing}）</p>
    </div>
    <div className={'grid grid-cols-2 gap-2'+(linked?repeated:'')}><div className="min-w-0"><strong className="block text-lg tabular-nums">{share(p.share[index]?.value)}</strong><small className="text-xs text-zinc-600 dark:text-zinc-300">{unit}占比{covered&&coverageTag(covered)}</small></div>
     <div className="min-w-0"><strong className="block text-lg tabular-nums [overflow-wrap:anywhere]">{count(p.raw[index]?.value)}</strong><small className="text-xs text-zinc-600 dark:text-zinc-300">截至當日 {covered?.days??7} 天{unit}{averaged&&(covered?.days??7)>1?'日平均':''}</small></div></div>
    <div className="flex flex-wrap gap-2 text-sm"><Link className={cardAction} href={personHref(p.name,date)}>每日儀表板</Link>
     <Link className={cardAction} href={trendHref(p.name)}>{trendLabel}</Link></div>
   </article>)}</div>
 </section>;
}

/** Region grouping and quick ranges from the Laravel mayor page. */
const REGIONS:[string,string[]][]=[['北部',['taipei','newtaipei','taoyuan','keelung','hsinchu','hsinchucounty','yilan']],['中部',['taichung','miaoli','changhua','nantou','yunlin']],['南部',['tainan','kaohsiung','chiayi','chiayicity','pingtung']],['東部',['hualien','taitung']],['離島',['penghu','kinmen','lienchiang']]];
const PERIODS:[number,string][]=[[7,'一週'],[10,'十天'],[30,'一個月'],[60,'兩個月'],[90,'一季']];
const METRICS:[string,string][]=[['tags_views','觀看引用'],['tags_video','影片引用'],['tags_result','重要度']];
// Same field and button styles as the other report forms (reportStyle), one touch-target height for every control in the row.
const dateInput=ui.input.replace('min-h-11','min-h-9')+' px-2';
const cardAction='inline-flex min-h-9 items-center rounded-md border border-zinc-300 px-2.5 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800';

type SwitcherProps={sharedRange?:boolean;city:string;search:Search;from?:string;to?:string};
export function MayorSwitcherLive(props:SwitcherProps){return <MayorSwitcher {...props} view={useMayorView(props.search)}/>;}
export function MayorSwitcher({city,search,from,to,view,sharedRange}:SwitcherProps&{view:View}){
 const one=(key:string)=>{const value=search[key];return Array.isArray(value)?value[0]:value;},shareView=view==='share';
 const href=(key:string,params:Record<string,string|undefined>)=>{const query=new URLSearchParams();params={...params,window:one('window'),aggregation:one('aggregation')};if(shareView)params={...params,view:'share'};for(const [k,v] of Object.entries(params))if(v)query.set(k,v);const text=query.toString();return `/mayor/cities/${encodeURIComponent(key)}${text?'?'+text:''}`;};
 const type=one('type'),days=one('days'),explicit=Boolean(one('from')||one('to')||one('today'));
 const base='inline-flex min-h-9 items-center rounded-md px-2.5 text-sm',idle=base+' text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800',active=base+' bg-brand-50 font-semibold text-brand-800 dark:bg-brand-950 dark:text-brand-200';
 const chip=(on:boolean,label:string,to:string)=><Link key={to+label} href={to} aria-current={on?'page':undefined} className={on?active:idle}>{label}</Link>;
 const cityHref=(key:string)=>href(key,{type,days,from:one('from'),to:one('to'),today:one('today')});
 const region=REGIONS.find(([,keys])=>keys.includes(city)),neighbours=region?.[1].filter(key=>key!==city&&cities[key])??[];
 const cityNav=(className:string)=><nav aria-label="縣市" className={'grid gap-2 sm:grid-cols-2 lg:grid-cols-5 '+className}>{REGIONS.map(([label,keys])=><div key={label} className="px-1 py-1"><p className="mb-1 px-1 text-xs font-semibold text-zinc-500">{label}</p><div className="flex flex-wrap gap-1">{keys.filter(key=>cities[key]).map(key=>chip(key===city,cities[key].label,cityHref(key)))}</div></div>)}</nav>;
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
  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
  <details className="group peer min-w-0 open:w-full"><summary className={ui.button+' cursor-pointer list-none gap-1.5'}>
   縣市：{cities[city]?.label??city}<span className="text-xs text-zinc-600 dark:text-zinc-300">切換縣市</span>
   <span aria-hidden="true" className="text-zinc-500 group-open:rotate-180">▾</span>
  </summary>{cityNav('mt-2')}</details>
  {/* The other cities of the same region need no press on wider screens. Opening the full list replaces this row. */}
  {neighbours.length>0&&<nav aria-label="同區縣市" className="flex flex-wrap items-center gap-1 max-sm:hidden peer-open:hidden"><span className="mr-1 text-xs text-zinc-600 dark:text-zinc-300">{region![0]}其他縣市</span>
   {neighbours.map(key=><Link key={key} href={cityHref(key)} prefetch={false} className={idle}>{cities[key]!.label}</Link>)}</nav>}
  </div>
  <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
   {!sharedRange&&<nav aria-label="日期範圍" className="flex flex-wrap gap-1">{PERIODS.map(([value,label])=>chip(!explicit&&Number(days||30)===value,label,href(city,{type,days:String(value)})))}</nav>}
   <nav aria-label="指標" className="flex flex-wrap items-center gap-1 border-zinc-300 sm:border-l sm:pl-4 dark:border-zinc-700">{METRICS.map(([value,label])=>chip((type||'tags_views')===value,label,href(city,{type:value,days,from:one('from'),to:one('to'),today:one('today')})))}
    <a href="#mayor-metrics" className="ml-1 whitespace-nowrap text-sm text-brand-700 hover:underline dark:text-brand-400">指標說明 ⓘ</a></nav>
   {/* The custom range replaces the generic filter form, whose metric and day-count fields repeated the chips. */}
   {!sharedRange&&<form key={`${type}|${from}|${to}`} action={`/mayor/cities/${encodeURIComponent(city)}`} aria-label="自訂日期範圍" className="flex flex-wrap items-end gap-2 border-zinc-300 text-sm sm:border-l sm:pl-4 dark:border-zinc-700">
    {['window','aggregation'].map(k=>one(k)&&<input key={k} type="hidden" name={k} value={one(k)}/>)}
    {type&&<input type="hidden" name="type" value={type}/>}
    {shareView&&<input type="hidden" name="view" value="share"/>}
    <fieldset className="min-w-0 max-sm:w-full"><legend className="mb-1 text-[13px] text-zinc-600 dark:text-zinc-400">自訂日期（台北時間，格式依裝置）</legend>
    <div className="grid grid-cols-2 gap-2 max-[360px]:grid-cols-1 [&_input]:min-w-0">
    <label className={ui.label}>開始日期
    <input type="date" name="from" defaultValue={from} aria-label="開始日期" className={dateInput}/>
    </label><label className={ui.label}>結束日期
    <input type="date" name="to" defaultValue={to} aria-label="結束日期" className={dateInput}/></label></div></fieldset>
    <button className={ui.primary.replace('min-h-11','min-h-9').replace('px-4','px-3')}>套用</button>
   </form>}
  </div>
 </div>;
}
