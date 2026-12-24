import Link from 'next/link';
import {ChannelAvatar} from './ChannelAvatar';
import {ChannelSourceList,cellSources} from './ChannelSource';
import {VideoThumbnail} from './VideoThumbnail';
import {MissingObservation} from './ObservationValue';
import {reportCards as cards} from './ReportCardLayout';
import {ReportDateFilter} from './ReportDateFilter';
import TableScroller from './TableScroller';
import {table as tableStyle} from '@/lib/table-styles';
import {reportStyle as ui} from '@/lib/report-styles';
import {count,dateTime,share} from '@/lib/format';
import {reportLinkPrefetch,safeReportHref,type ReportCell,type ReportColumn,type ReportValue} from '@/lib/report-contract';
import {numericColumn,reportLeadIndex,shareColumn} from '@/lib/report-table';
import {stackOnPhones,uniformColumns} from '@/lib/report-table-layout';
// Group period rankings keep the full metric definitions on desktop. The
// mobile headers share a qualifier so four values fit alongside the group.
const groupTitles:Record<string,[string,string]>={
 views:['累計觀看','加總'],viewsMedian:['日觀看','中位數'],
 videos:['已觀測','影片數'],videosMedian:['日影片數','中位數'],
 viewsKnownDays:['觀看','有值日數'],videosKnownDays:['影片','有值日數'],
 observedDays:['有資料','日數'],requestedDays:['選定','日數'],
};
const dailyStatus = new Map([
 ['已有快取','有資料'],['尚無快取','缺少資料'],['詞彙快取無法解析','詞彙資料無法讀取'],
]);
function displayColumn(column:ReportColumn) {
 if(column.key==='observedBuckets'&&column.label==='已觀測分類日桶')return {...column,label:'已有紀錄（4 類 × 7 天）'};
 if(column.key==='pendingBuckets'&&column.label==='累積中分類日桶')return {...column,label:'仍在更新的紀錄'};
 if(column.key==='observedDays'&&column.label==='有快取日數')return {...column,label:'有資料日數'};
 if(column.key==='missingDays'&&column.label==='無快取日數')return {...column,label:'缺少資料日數'};
 return column;
}
function ColumnTitle({column,group}:{column:ReportColumn;group:boolean}){
 const short=group&&Object.hasOwn(groupTitles,column.key)?groupTitles[column.key]:null;
 return <>{short?<><span className="hidden sm:inline">{column.label}</span><span className="sm:hidden">{short[0]}<br/>{short[1]}</span></>:column.label}{column.unit&&<span>（{column.unit}）</span>}</>;
}

const dailyHeaders:Record<string,string>={channels:'頻道',videos:'影片',views:'累計觀看',statusLabel:'來源',dailyValue:'原值',value:'差值',periodTotal:'期間合計'};
type DateView='ranking'|'totals'|'trend'|'detail';
type Row=Record<string,ReportValue|ReportCell>;
function dateGaps(view:DateView|undefined,columns:ReportColumn[],rows:Row[]){
 if(!view||view==='detail')return;
 const measurements=view==='totals'?['channels','videos','views']:columns.filter(c=>numericColumn(c)
  && !['movingDays','observedDays','viewsKnownDays','videosKnownDays','observedBuckets','pendingBuckets'].includes(c.key)
  && !c.key.endsWith('：日數')).map(c=>c.key);
 // Matrix rows are unpaginated. A source can be present with no ranked terms.
 // For totals and rolling metrics, coverage counters are not measurements.
 const matrix=view==='ranking';
 const dates=matrix?columns.slice(1).map(c=>c.key):rows.map(row=>row.date);
 if(new Set(dates).size!==dates.length)return;
 const empty=new Set<string>();
 for(const [i,date] of dates.entries()){
  if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date))return;
  const present=matrix?rows.some(row=>row[date]!=null):
   measurements.some(key=>{
    const cell=rows[i][key];
    return Number.isFinite(cell && typeof cell==='object'?cell.value:cell);
   });
  if(!present)empty.add(date);
 }
 if(empty.size && (empty.size<dates.length || view==='totals'))return {empty,total:dates.length,known:dates.length-empty.size};
}

export function ReportTable({columns:rawColumns,rows,label,showMobileScrollHint=false,foldUniform=false,card=false,mobileCards=false,differenceDays,dateView,rawFirst=false,paged=false,reversals}:{
 columns:ReportColumn[];rows:Row[];label:string;showMobileScrollHint?:boolean;foldUniform?:boolean;card?:boolean;
 mobileCards?:boolean;differenceDays?:number;dateView?:DateView;rawFirst?:boolean;paged?:boolean;reversals?:ReadonlyMap<string,string>;
}){
 // Raw day reports expose the ranking score and its identical source value.
 // Collapse only that exact duplicate, never two different metrics that tie.
 const duplicate=rawColumns.some(c=>c.key==='dailyValue'&&c.label==='當日原值') &&
  rawColumns.some(c=>c.key==='value'&&c.label==='當日原值') && rows.every(r=>r.value===r.dailyValue);
 const all=rawColumns.filter(c=>!duplicate||c.key!=='value').map(displayColumn);
 // In the detail list, place the observed value beside the term. Keep the API
 // row order and rank numbers, including ties, exactly as returned.
 if(rawFirst){
  const score=all.findIndex(c=>c.key==='value'),raw=all.findIndex(c=>c.key==='dailyValue');
  if(score>=0&&raw>score)all.splice(score,0,...all.splice(raw,1));
 }
 const people=all.length>1&&all[0].key==='date'&&all.slice(1).every(c=>/^person_\d+$/.test(c.key));
 const daily=all.length>1&&all[0].key==='rank'&&all.slice(1).every(c=>/^\d{4}-\d{2}-\d{2}$/.test(c.key));
 const gaps=dateGaps(dateView,all,rows);
 const compact=dateView==='totals'||dateView==='detail';
 const commonStatus=(subset:Row[])=>{
  const status=subset[0]?.statusLabel;
  return dateView==='totals'&&all.some(c=>c.key==='statusLabel')&&typeof status==='string'&&status&&subset.every(r=>r.statusLabel===status)
   ?dailyStatus.get(status)??status:undefined;
 };
 const status=commonStatus(rows);
 const filteredStatus=!status&&gaps?.known&&dateView==='totals'
  ?commonStatus(rows.filter(r=>!gaps.empty.has(String(r.date)))):undefined;
 const shared=(key:string)=>key==='statusLabel'&&!!filteredStatus||undefined;
 const gapColumn=(key:string)=>daily&&gaps?.empty.has(key)||undefined;
 const latestRight=daily&&all[1].key<all[all.length-1].key;
 const group=all[0]?.key==='group'&&all.some(c=>c.key==='viewsMedian')&&all.some(c=>c.key==='videosMedian');
 // Equal values for different people or dates are still distinct observations.
 const uniform=foldUniform&&!dateView&&!people&&!daily&&!rawFirst&&!duplicate?uniformColumns(all,rows,all.length>3?reportLeadIndex(all,rows):-1):[];
 const folded=new Set(uniform.map(u=>u.column.key));
 if(status)folded.add('statusLabel');
 const columns=folded.size?all.filter(column=>!folded.has(column.key)):all;
 const wide=columns.length>3||people||daily,lead=wide?reportLeadIndex(columns,rows):-1,stack=!compact&&!mobileCards&&!wide&&stackOnPhones(columns,rows);
 const phoneClip=!wide&&!stack&&!mobileCards;
 // Keep the identity, date and ranking metric in the first part of each card.
 // Long daily breakdowns and secondary historical metrics open per record.
 const continuous=columns.some(c=>c.key==='startedAt');
 const extra=new Set(mobileCards?columns.filter(c=>/^\d{4}-\d{2}-\d{2}$/.test(c.key)||
  continuous&&['periodAverage','allTimePeak','observedDays','sourceLogRows'].includes(c.key)):[]);
 const mobileCell=(column:ReportColumn,i:number)=>{
  if(!mobileCards)return '';
  const title=(i===lead||column.key==='name')&&!numericColumn(column)&&!column.kind?.startsWith('date');
  const full=title||['video','channel','peakVideo','tags','startedAt','filter'].includes(column.key);
  const priority=title?'max-sm:order-first max-sm:text-[15px] max-sm:font-semibold':
   column.key==='channel'?'max-sm:order-1':column.key==='tags'?'max-sm:order-3':
   ['evidence','trend','peakVideo'].includes(column.key)?'max-sm:order-4':extra.has(column)?'max-sm:order-6':'max-sm:order-2';
  return ' '+[cards.cell,full?cards.wide:'',title?'':cards.label,priority,
   ['peak','current','total','score',(rawFirst||duplicate)?'dailyValue':'value'].includes(column.key)?'max-sm:font-semibold':''].join(' ');
 };
 const cellClass=(column:ReportColumn,i:number,head=false)=>
  (i===lead?(head?tableStyle.leadHead:tableStyle.lead):numericColumn(column)?tableStyle.num:tableStyle.cell)
  +((rawFirst||duplicate)&&column.key==='dailyValue'?' font-semibold':'')+(group?' max-sm:px-1':'')+(people&&head&&i>0?' max-w-36 whitespace-normal [overflow-wrap:anywhere]':'');
 const table=<>
  {(status||filteredStatus)&&<span className={'mb-1 text-xs text-zinc-600 dark:text-zinc-400 '+(status?'block':'hidden')} data-filter-note={filteredStatus?true:undefined}>
   {status?'全部日期':'有值日'}來源狀態 · {status||filteredStatus}
  </span>}
  {uniform.length>0&&<p className="mb-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-zinc-600 dark:text-zinc-400">
   <span>每列相同：</span>{uniform.map(({column,value})=><span key={column.key} className="whitespace-nowrap">
    {column.label}{column.unit?`（${column.unit}）`:''} <strong className="font-medium tabular-nums text-zinc-800 dark:text-zinc-200">{shareColumn(column)?share(value):count(value)}{column.kind==='percent'?'%':''}</strong>
   </span>)}
  </p>}
  {group&&<p className="mb-2 text-xs text-zinc-600 dark:text-zinc-400 sm:hidden">觀看加總只計已觀測影片，中位數只計有值日。— 表示無觀測值。</p>}
  <TableScroller key={daily?all[1].key+all.at(-1)!.key:undefined} card={card} label={label+'表格，可左右捲動'} startAtEnd={latestRight} dateColumns={daily} showMobileScrollHint={showMobileScrollHint}>
   <table className={'w-full text-left text-sm '+tableStyle.nowrap+(stack?' '+tableStyle.stack:'')
     +(compact?' max-sm:text-[13px] max-sm:[&_:is(th,td)]:px-1 max-sm:[&_:is(th,td)]:py-2 max-sm:[&_.table-lead-box]:max-w-none! max-sm:[&_.table-clip]:max-w-28 max-sm:[&_.table-clip]:whitespace-normal max-sm:[&_.table-clip]:[overflow-wrap:anywhere]':'')
     +(daily?' max-sm:table-fixed max-sm:min-w-full max-sm:w-[calc(3rem+var(--shown-dates,var(--dates))*var(--date-width))] max-sm:[--date-width:calc((100cqw-3rem)/2)] max-[21.25rem]:[--date-width:calc(100cqw-3rem)] max-sm:[&_th:first-child]:w-12 max-sm:[&_th:not(:first-child)]:snap-start max-sm:[&_td]:whitespace-normal max-sm:[&_td]:[overflow-wrap:anywhere]':'')
     +(mobileCards?' '+cards.table+' max-sm:[&_.table-lead-box]:max-w-none! max-sm:[&_.truncate]:max-w-none max-sm:[&_.truncate]:whitespace-normal max-sm:[&_.truncate]:overflow-visible max-sm:[&_details]:w-full max-sm:[&_.table-lead]:bg-transparent':'')} style={daily?{'--dates':columns.length-1} as React.CSSProperties:undefined}>
    <thead className="bg-(--table-head-bg) text-xs text-zinc-600 dark:text-zinc-400">
     <tr>{columns.map((column,i)=><th key={column.key} scope="col" data-date-gap={gapColumn(column.key)} data-shared-status={shared(column.key)} className={cellClass(column,i,true)}>{compact&&Object.hasOwn(dailyHeaders,column.key)&&(column.key!=='value'||column.label==='相對期間平均差')
      ?<><span className="max-sm:sr-only">{column.label}</span><span aria-hidden="true" className="sm:hidden">{dailyHeaders[column.key]}</span></>
      :<ColumnTitle column={column} group={group}/>}</th>)}</tr>
    </thead>
    <tbody className={mobileCards?cards.body+' sm:divide-y sm:divide-zinc-100 sm:dark:divide-zinc-800':'divide-y divide-zinc-100 dark:divide-zinc-800'}>
     {rows.map((row,index)=><tr data-date-gap={!daily&&typeof row.date==="string"&&gaps?.empty.has(row.date)||undefined} className={tableStyle.row+(mobileCards?' '+cards.row+' max-sm:[&:not(:has(input:checked))>td[data-extra]]:hidden':'')} key={index}>
      {columns.map((column,i)=><td data-date-gap={gapColumn(column.key)} data-shared-status={shared(column.key)} data-label={mobileCards&&column.unit?column.label+'（'+column.unit+'）':column.label} data-extra={extra.has(column)||undefined} key={column.key} className={cellClass(column,i)+mobileCell(column,i)}>
       {i===lead?<div className={tableStyle.leadBox}><Cell value={row[column.key]} column={column} lead/></div>
        :<Cell value={row[column.key]} column={column} otherTags={column.key==='tags'&&typeof row.otherTags==='number'?row.otherTags:0} phoneClip={phoneClip} people={people} daily={daily} differenceDays={differenceDays} reversals={reversals}/>}
      </td>)}
      {extra.size>0&&<td className="order-5 col-span-full border-0 p-0 sm:hidden">
       <label className="flex min-h-10 cursor-pointer items-center gap-2 border-t border-(--line) text-sm text-brand-700 dark:text-brand-300">
        <input type="checkbox" className="size-4 accent-brand-700"/>
        {columns.some(c=>c.key==='term')?'顯示逐日數值':'顯示其他觀測欄位'}（{extra.size}）
       </label>
      </td>}
     </tr>)}
    </tbody>
   </table>
  </TableScroller>
 </>;
 if(!gaps)return table;
 if(!gaps.known)return <details>
  <summary className="cursor-pointer py-3 text-sm">共 {gaps.total} 天均無總量數值，查看每日來源狀態</summary>
  {table}
 </details>;
 return <ReportDateFilter label={label} ranking={daily} paged={paged} known={gaps.known} total={gaps.total}>
  {table}
 </ReportDateFilter>;
}
function Cell({value,column,otherTags=0,lead=false,phoneClip=false,people=false,daily=false,differenceDays,reversals}:{value:ReportValue|ReportCell|undefined;column:ReportColumn;otherTags?:number;lead?:boolean;phoneClip?:boolean;people?:boolean;daily?:boolean;differenceDays?:number;reversals?:ReadonlyMap<string,string>}){
 const cell=value!==null&&typeof value==='object'?value:{value:value??null};
 // Native disclosure remains keyboard-operable without hydrating every row.
 if(column.key==='tags'&&column.label==='頻道分類'&&typeof cell.value==='string'){
  const tags=cell.value.split(' · ').map(tag=>tag.trim()).filter(Boolean);
  // The live lists name a few categories only; an empty one must not read as a channel without any.
  if(!tags.length&&otherTags>0)return <span className="text-zinc-600 dark:text-zinc-400">其他 {count(otherTags)} 項</span>;
  if(tags.length>1)return <details className="group/categories w-40 whitespace-normal"><summary className="flex cursor-pointer items-center gap-1 rounded focus-visible:outline-2 focus-visible:outline-offset-2" aria-label={`頻道分類：${tags[0]}，另 ${tags.length-1} 項`}><span className="min-w-0 truncate" title={tags[0]}>{tags[0]}</span><span className="shrink-0 text-xs text-zinc-500 dark:text-zinc-400"><span className="group-open/categories:hidden">+{tags.length-1}</span><span className="hidden group-open/categories:inline">收合</span></span></summary><ul className="mt-1 space-y-1 break-words text-xs">{tags.slice(1).map((tag,i)=><li key={i}>{tag}</li>)}</ul></details>;
 }
 const sources=cellSources(cell);
 const href=sources?undefined:safeReportHref(cell.href);
 const text=(cell.value===null||(typeof cell.value==='string'&&!cell.value.trim())||(typeof cell.value==='number'&&!Number.isFinite(cell.value)))
  ?<MissingObservation/>
  :column.kind==='date'&&typeof cell.value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(cell.value)
   ?cell.value
   :column.kind==='date'||column.kind==='datetime'
   ?dateTime(String(cell.value),column.kind==='date')
   :typeof cell.value==='number' && (column.key==='dailyId'||column.key==='periodId')
    ? '#'+cell.value
   :typeof cell.value==='number'
    ?`${shareColumn(column)?share(cell.value):count(cell.value)}${column.kind==='percent'?'%':''}`
    :typeof cell.value==='boolean'
     ?cell.value?'是':'否'
     :column.key==='statusLabel'?dailyStatus.get(cell.value)??cell.value:cell.value;
 // One line per cell: long text is cut with an ellipsis and keeps the full text as its title.
 const clip=daily?'inline-block max-w-full whitespace-normal align-top [overflow-wrap:anywhere] sm:max-w-xs':lead?tableStyle.leadText+' inline-block align-top sm:max-w-xs':(column.key==='channel'||cell.media?.kind==='channel'?'inline-block min-w-0 max-w-40 truncate align-top':tableStyle.clip)+(phoneClip?' max-sm:max-w-36':'');
 // Source names share that one clipped line; each keeps its own icon and the list keeps the full title.
 const label=sources?<ChannelSourceList sources={sources} className={clip}/>:typeof text==='string'&&!numericColumn(column)?<span className={clip} title={text}>{text}</span>:text;
 const row='inline-flex min-w-0 max-w-full items-center gap-2 align-top';
 const media=!sources&&cell.media&&<span className={(lead?tableStyle.leadExtra+' ':'')+'shrink-0'}>{cell.media.kind==='channel'?<ChannelAvatar avatar={cell.media.avatar} title={typeof cell.value==='string'?cell.value:undefined} size={20}/>:<VideoThumbnail videoId={cell.media.videoId} width={48} height={27}/>}</span>;
 const content=media?<span className={row}>{media}{label}</span>:label;
 const rendered=href?(href.startsWith('/')
  ?<Link className={ui.link+(media?'':' '+row)} href={href} prefetch={reportLinkPrefetch(href)}>{content}</Link>
  :<a className={ui.link+' '+row} href={href} target="_blank" rel="noopener noreferrer">{content}<span className="shrink-0">↗</span><span className="sr-only">（另開視窗）</span></a>)
  :content;
 if(!cell.detail)return <>{rendered}</>;
 if(people){
  // The API already repeats the primary count in its detail. Keep the
  // topic count and any partial-publication reason on a separate line.
  const detail=cell.detail.replace(`；${cell.value} 部影片引用`,'');
  return <span className="inline-block w-24 whitespace-normal align-top" title={cell.detail}>
   <span className="font-medium">{rendered}{typeof cell.value==='number'&&' 部影片引用'}</span>
   <small className="block text-xs text-zinc-600 dark:text-zinc-400">{detail}</small>
  </span>;
 }
 if(daily && (differenceDays || cell.detail.startsWith('當日 '))){
  // Keep the API's formatted numbers, including zero and the original precision.
  const [score,raw,total,...more]=cell.detail.split(' · ');
  if(raw?.startsWith('當日 ') && total?.startsWith('期間合計 ') && !more.length &&
    (score===raw || (score.startsWith('差值 ') && differenceDays))){
   const reversal=score!==raw&&reversals?.get(column.key+cell.value);
   // Prefix a positive difference without reformatting the API's rounded text.
   const difference=score.replace(/^差值 (?=[0-9,.]*[1-9])/,'差值 +');
   return <span className="inline-flex max-w-full flex-col gap-0.5 whitespace-normal align-top tabular-nums [overflow-wrap:anywhere]">
    {rendered}
    <strong className="text-base font-semibold">{raw.replace('當日 ','當日原值 ')}</strong>
    <small className="text-xs text-zinc-600 dark:text-zinc-400">
     {score!==raw&&<span className="block font-medium text-zinc-800 dark:text-zinc-200">{difference}</span>}
     {total}
     {reversal&&<span className="block text-amber-900 dark:text-amber-300">{reversal}</span>}
    </small>
   </span>;
  }
 }
 if(daily && differenceDays && cell.detail.startsWith('差值 ')){
  // Preserve the API's rounding and only annotate a confirmed difference ranking.
  const [score,...context]=cell.detail.split(' · ');
  return <span className="inline-flex max-w-full flex-col gap-0.5 align-top tabular-nums">
   {rendered}
   <span className="whitespace-normal text-[13px] font-semibold">{score}
    <span className="ml-1 text-xs font-normal text-zinc-600 dark:text-zinc-400">按 {differenceDays} 天</span></span>
   {context.length>0&&<small className="whitespace-normal text-xs text-zinc-600 dark:text-zinc-400">{context.join(' · ')}</small>}
  </span>;
 }
 if(daily)return <span className="inline-flex max-w-full flex-col gap-0.5 align-top">
  {rendered}<small className="whitespace-normal text-xs text-zinc-600 dark:text-zinc-400">{cell.detail}</small>
 </span>;
 // The detail follows on the same line and is the first thing cut.
 return <span className={row}>{rendered}<small className={(lead?tableStyle.leadExtra+' ':'')+'min-w-0 max-w-xs shrink-3 truncate text-xs'} title={cell.detail}>{cell.detail}</small></span>;
}
