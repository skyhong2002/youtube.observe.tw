'use client';
import {Fragment,useCallback,useEffect,useMemo,useRef,useState} from 'react';
import Link from 'next/link';
import {withChannelUploads,type ChannelDirectory,type ChannelUploads,type ManagedChannel,type ManagedChannelList,type ManagedChannelStatus} from '../../../../shared/manage-contracts';
import {ChannelAvatar} from '@/components/ChannelAvatar';
import {pill,pillOff,pillOn} from '@/lib/pill-styles';
import {AccountError,accountMessage} from '@/lib/account-client';
import {compact,count,dateTime} from '@/lib/format';
import {readChannelAdmin} from '@/lib/channel-admin-client';
import {table} from '@/lib/table-styles';
import {ErrorNotice,LoadingNotice} from '@/components/reader/StateNotice';
import {button,field,muted} from '@/components/reader/styles';
import SortTable,{type SortColumn} from './SortTable';
import ChannelTools,{focusTagEditor} from './ChannelTools';
export const CHANNEL_STATUS:Record<ManagedChannelStatus,{label:string;tone:string;rank:number}>={
 stale:{label:'統計逾期',tone:'text-amber-800 bg-amber-50 dark:text-amber-200 dark:bg-amber-950',rank:0},
 empty:{label:'尚未抓到影片',tone:'text-amber-800 bg-amber-50 dark:text-amber-200 dark:bg-amber-950',rank:1},
 quiet:{label:'近 30 天無新片',tone:'text-zinc-700 bg-zinc-100 dark:text-zinc-300 dark:bg-zinc-800',rank:2},
 active:{label:'正常',tone:'text-emerald-800 bg-emerald-50 dark:text-emerald-200 dark:bg-emerald-950',rank:3},
 archived:{label:'已封存',tone:'text-zinc-600 bg-zinc-100 dark:text-zinc-400 dark:bg-zinc-800',rank:4},
};
const STATUSES=Object.keys(CHANNEL_STATUS) as ManagedChannelStatus[];
const time=(value:string|null)=>value?Date.parse(value):null;
/** Search matches the title, the YouTube channel ID or the local channel number. */
export function channelMatches(row:ManagedChannel,query:string){const q=query.trim().toLowerCase();return !q||row.channelTitle.toLowerCase().includes(q)||row.youtubeChannelId.toLowerCase()===q||String(row.channelId)===q;}
async function readDirectory(signal:AbortSignal){
 const directory=await readChannelAdmin<ChannelDirectory>('/auth/admin/channels?view=directory',signal);
 if(!Array.isArray(directory.channels)||!Array.isArray(directory.tags)||directory.channels.some(row=>typeof row.archived!=='boolean'))throw new AccountError('ACCOUNT_UNAVAILABLE');
 return directory;
}

function useChannelSection<T>(read:(signal:AbortSignal)=>Promise<T>,unavailable:string,enabled=true){
 const requested=useRef(0);
 const [{data,version},setSnapshot]=useState<{data:T|null;version:number}>({data:null,version:0}),[error,setError]=useState(''),[attempt,setAttempt]=useState(0);
 useEffect(()=>{
  if(!enabled)return;
  const controller=new AbortController();
  setError('');
  void read(controller.signal).then(value=>{
   if(!controller.signal.aborted&&attempt===requested.current)setSnapshot({data:value,version:attempt});
  }).catch(e=>{
   if(controller.signal.aborted||attempt!==requested.current)return;
   setError(e instanceof AccountError&&e.code==='ACCOUNT_UNAVAILABLE'?unavailable:accountMessage(e));
  });
  return()=>controller.abort();
 },[read,unavailable,enabled,attempt]);
 const reload=()=>{const next=++requested.current;setAttempt(next);return next;};
 return {data,version,error,reload};
}

export default function Channels(){
 const {data,version,error,reload}=useChannelSection(readDirectory,'頻道與標籤暫時無法讀取。');
 const [editing,setEditing]=useState<number|null>(null);
 const opener=useRef<HTMLElement|null>(null);
 // Only a first read that failed replaces the page. A failed refresh keeps the tools and, above all, the
 // address and tags an administrator is still typing.
 if(!data)return error?<ErrorNotice message={error} onRetry={reload} retryLabel="重新讀取"/>:<LoadingNotice>正在載入頻道與標籤…</LoadingNotice>;
 // The tag editor opens above the table; closing it goes back to the row it was opened from.
 const edit=(id:number|null)=>{if(id===null){setEditing(null);const back=opener.current;opener.current=null;if(back?.isConnected)back.focus();return;}opener.current=document.activeElement instanceof HTMLElement?document.activeElement:null;if(id===editing)focusTagEditor();else setEditing(id);};
 return <div className="grid min-w-0 gap-4">
  <a href="#channel-list" className={button+' w-full sm:hidden'}>跳到頻道清單（{count(data.channels.length)} 個）</a>
  {error&&<ErrorNotice message={`無法更新清單，以下是 ${dateTime(data.generatedAt)} 的資料。${error}`} onRetry={reload} retryLabel="重新讀取"/>}
  <ChannelTools data={data} version={version} editing={editing} onEdit={edit} onApplied={reload}/>
  <ChannelReport directory={data} onEdit={edit}/>
 </div>;
}

type ReportSnapshot={directory:ChannelDirectory;report:ChannelUploads};
export function channelTableData(directory:ChannelDirectory,snapshot:ReportSnapshot){
 if(directory===snapshot.directory)return withChannelUploads(directory,snapshot.report);
 // Use current tags immediately, but only show rows covered by the last successful report.
 const covered=new Set(snapshot.directory.channels.map(row=>row.channelId));
 return withChannelUploads({...directory,channels:directory.channels.filter(row=>covered.has(row.channelId))},snapshot.report);
}

/** Bookmarklet users can finish an edit without ever reading the entire video archive. */
function ChannelReport({directory,onEdit}:{directory:ChannelDirectory;onEdit:(id:number)=>void}){
 const heading=useRef<HTMLDivElement>(null),[visible,setVisible]=useState(false);
 useEffect(()=>{
  if(visible||!heading.current)return;
  if(typeof IntersectionObserver==='undefined'){setVisible(true);return;}
  const observer=new IntersectionObserver(entries=>{
   if(entries.some(entry=>entry.isIntersecting))setVisible(true);
  },{rootMargin:'200px'});
  observer.observe(heading.current);
  return()=>observer.disconnect();
 },[visible]);
 const readReport=useCallback(async(signal:AbortSignal)=>{
  const report=await readChannelAdmin<ChannelUploads>('/auth/admin/channels?view=uploads',signal);
  if(!Array.isArray(report.uploads))throw new AccountError('ACCOUNT_UNAVAILABLE');
  return {directory,report};
 },[directory]);
 const {data:snapshot,error,reload}=useChannelSection(readReport,'影片統計暫時無法讀取，仍可使用上方的內容管理工具。',visible);
 const data=useMemo(()=>snapshot&&channelTableData(directory,snapshot),[directory,snapshot]);
 return <>
  <div ref={heading} className="mt-4 border-t border-zinc-200 pt-6 dark:border-zinc-800"><h2 id="channel-list" tabIndex={-1} className="scroll-mt-24 text-lg font-semibold">頻道清單</h2><p className={'mt-1 text-sm '+muted}>篩選收錄狀態與標籤，查看頻道的更新情況。</p></div>
  {!visible&&<button type="button" className={button+' justify-self-start'} onClick={()=>setVisible(true)}>載入頻道清單</button>}
  {error&&<ErrorNotice message={data?`無法更新統計，影片數沿用 ${dateTime(data.generatedAt)} 的資料，新增頻道待更新後列出。${error}`:error} onRetry={reload} retryLabel="重新讀取"/>}
  {visible&&!error&&!data&&<LoadingNotice>正在載入影片統計…</LoadingNotice>}
  {data&&<ChannelTable data={data} onEdit={onEdit}/>}
 </>;
}

function ChannelTable({data,onEdit:edit}:{data:ManagedChannelList;onEdit:(id:number)=>void}){
 const [query,setQuery]=useState(''),[status,setStatus]=useState<ManagedChannelStatus|null>(null),[tag,setTag]=useState<number|0|null>(null);
 const names=useMemo(()=>new Map(data.tags.map(t=>[t.id,t.name])),[data]);
 const searched=useMemo(()=>data.channels.filter(row=>channelMatches(row,query)),[data,query]);
 const inTag=(row:ManagedChannel)=>tag===null||(tag===0?!row.tags.length:row.tags.includes(tag));
 const rows=searched.filter(row=>inTag(row)&&(status===null||row.status===status));
 // Each filter's counts apply the other filters, so a pill shows what picking it would leave.
 const statusCounts=new Map<ManagedChannelStatus,number>(),tagCounts=new Map<number,number>();
 for(const row of searched){if(inTag(row))statusCounts.set(row.status,(statusCounts.get(row.status)??0)+1);if(status===null||row.status===status){if(!row.tags.length)tagCounts.set(0,(tagCounts.get(0)??0)+1);for(const id of row.tags)tagCounts.set(id,(tagCounts.get(id)??0)+1);}}
 const filtered=query.trim()!==''||tag!==null||status!==null,clear=()=>{setQuery('');setTag(null);setStatus(null);};
 const tagName=(id:number)=>names.get(id)??id,tagButton='hover:text-brand-700 hover:underline dark:hover:text-brand-400 ';
 const columns:SortColumn<ManagedChannel>[]=[
  {key:'title',label:'頻道',sort:r=>r.channelTitle,cell:r=><Link href={`/channels/${r.channelId}`} className="flex min-w-0 items-center gap-2 font-medium hover:underline" title={`${r.channelTitle}（${r.youtubeChannelId||'無 YouTube ID'} · #${r.channelId}）`}><ChannelAvatar avatar={r.channelAvatar} title={r.channelTitle} size={24}/><span className={`${table.leadText} sm:max-w-60`}>{r.channelTitle}</span></Link>},
  {key:'week',label:'7 天新片',num:true,sort:r=>r.weekVideos,cell:r=>count(r.weekVideos)},
  {key:'status',label:'收錄狀態',sort:r=>CHANNEL_STATUS[r.status].rank,first:'asc',cell:r=><span className={'rounded-full px-2 py-0.5 text-xs '+CHANNEL_STATUS[r.status].tone}>{CHANNEL_STATUS[r.status].label}</span>},
  {key:'tags',label:'分類',sort:r=>r.tags.length?r.tags.map(id=>names.get(id)??id).join('、'):null,cell:r=>r.tags.length?<span className="inline-block max-w-xs truncate align-middle text-xs text-zinc-600 dark:text-zinc-400" title={r.tags.map(id=>names.get(id)??id).join('、')}>{r.tags.map((id,i)=><Fragment key={id}>{i>0&&'、'}<button type="button" className={'hover:text-brand-700 hover:underline dark:hover:text-brand-400 '+(tag===id?'font-semibold text-brand-700 dark:text-brand-400':'')} title={`只看「${names.get(id)??id}」分類`} onClick={()=>setTag(tag===id?null:id)}>{names.get(id)??id}</button></Fragment>)}</span>:<button type="button" className="min-h-6 text-xs text-zinc-600 hover:text-brand-700 dark:text-zinc-400 hover:underline dark:hover:text-brand-400" title="只看未分類的頻道" onClick={()=>setTag(tag===0?null:0)}>未分類</button>,
   card:r=>r.tags.length?<span className="flex flex-wrap gap-x-3">{r.tags.map(id=><button key={id} type="button" aria-pressed={tag===id} className={'min-h-8 text-left underline underline-offset-4 '+tagButton+(tag===id?'font-semibold text-brand-700 dark:text-brand-400':'')} onClick={()=>setTag(tag===id?null:id)}><span className="sr-only">只看分類：</span>{tagName(id)}</button>)}</span>:<button type="button" aria-pressed={tag===0} className={'min-h-8 underline underline-offset-4 '+tagButton} onClick={()=>setTag(tag===0?null:0)}><span className="sr-only">只看</span>未分類</button>},
  {key:'edit',label:'編輯',cell:r=><button type="button" className="min-h-8 px-1 text-xs text-brand-700 underline-offset-4 hover:underline dark:text-brand-400" aria-label={`編輯 ${r.channelTitle} 的分類`} onClick={()=>edit(r.channelId)}>分類</button>},
  {key:'subscribers',label:'訂閱',num:true,sort:r=>r.subscribers,cell:r=>compact(r.subscribers)},
  {key:'videos',label:'影片',num:true,sort:r=>r.videos,cell:r=>count(r.videos)},
  {key:'latest',label:'最新影片',num:true,time:true,sort:r=>time(r.latestVideoAt),cell:r=>r.latestVideoAt?dateTime(r.latestVideoAt,true):'—'},
  {key:'stats',label:'統計更新',num:true,time:true,sort:r=>time(r.statsAt),cell:r=>r.statsAt?dateTime(r.statsAt):'—'},
  {key:'added',label:'加入',num:true,time:true,sort:r=>time(r.addedAt),cell:r=>r.addedAt?dateTime(r.addedAt,true):'—'},
 ];
 const sortedTags=[...data.tags].sort((a,b)=>(tagCounts.get(b.id)??0)-(tagCounts.get(a.id)??0)||a.id-b.id);
 return <div className="grid min-w-0 gap-4">
  <div className="flex flex-wrap items-center gap-2">
   <input type="search" className={field+' w-full sm:w-72'} placeholder="搜尋頻道名稱、YouTube ID 或編號" aria-label="搜尋頻道" value={query} onChange={e=>setQuery(e.target.value)}/>
   <select className={field+' w-full sm:w-auto'} aria-label="頻道分類" value={tag===null?'':String(tag)} onChange={e=>setTag(e.target.value===''?null:Number(e.target.value))}>
    <option value="">全部分類</option><option value="0">未分類（{tagCounts.get(0)??0}）</option>
    {sortedTags.map(t=><option key={t.id} value={t.id}>{t.name}（{tagCounts.get(t.id)??0}）</option>)}
   </select>
   {filtered&&<button type="button" className={button} onClick={clear}>清除條件</button>}
  </div>
  <div className="flex flex-wrap gap-2" role="group" aria-label="收錄狀態">
   <button type="button" aria-pressed={status===null} className={pill+' '+(status===null?pillOn:pillOff)} onClick={()=>setStatus(null)}>全部 <span className="tabular-nums">{[...statusCounts.values()].reduce((a,b)=>a+b,0)}</span></button>
   {STATUSES.map(s=><button type="button" key={s} aria-pressed={status===s} className={pill+' '+(status===s?pillOn:pillOff)} onClick={()=>setStatus(status===s?null:s)}>{CHANNEL_STATUS[s].label} <span className="tabular-nums">{statusCounts.get(s)??0}</span></button>)}
  </div>
  <SortTable rows={rows} columns={columns} rowKey={r=>r.channelId} label="頻道管理表" initial={{key:'week',dir:'desc'}} page={200} cards={{
    head:r=><Link href={`/channels/${r.channelId}`} className="flex min-w-0 items-center gap-3 text-base font-medium hover:underline"><ChannelAvatar avatar={r.channelAvatar} title={r.channelTitle} size={36}/><span className="min-w-0 [overflow-wrap:anywhere]">{r.channelTitle}</span></Link>,
    name:r=>r.channelTitle,main:['status','tags','week','latest'],skip:['edit'],
    actions:r=><button type="button" className={button+' w-full'} onClick={()=>edit(r.channelId)}>編輯分類<span className="sr-only">：{r.channelTitle}</span></button>,
   }} empty="沒有符合條件的頻道。" onClear={filtered?clear:undefined} summary={`共 ${count(data.channels.length)} 個頻道，符合條件 ${count(rows.length)} 個 · 資料時間 ${dateTime(data.generatedAt)}`}/>
 </div>;
}
