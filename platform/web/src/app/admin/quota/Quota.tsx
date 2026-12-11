'use client';
import {useEffect,useState} from 'react';
import type {YoutubeQuotaKey,YoutubeQuotaStatus} from '../../../../../shared/manage-contracts';
import TableScroller from '@/components/TableScroller';
import {readerFetch} from '@/lib/reader';
import {accountMessage} from '@/lib/account-client';
import {count} from '@/lib/format';
import {table} from '@/lib/table-styles';
import {button,card,note} from '@/app/my/ReaderGate';
const REFRESH=60000;
const taipei=(iso:string)=>new Date(iso).toLocaleString('zh-TW',{timeZone:'Asia/Taipei',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
function until(iso:string,now:number){const m=Math.max(0,Math.round((Date.parse(iso)-now)/60000));return m>=60?`${Math.floor(m/60)} 小時 ${m%60} 分`:`${m} 分`;}
type Level='ok'|'near'|'full';
const level=(used:number,limit:number|null,exhausted:boolean):Level=>exhausted||(limit!==null&&used>=limit)?'full':limit!==null&&used>=limit*0.9?'near':'ok';
const fill:Record<Level,string>={ok:'bg-zinc-700 dark:bg-zinc-300',near:'bg-amber-500 dark:bg-amber-400',full:'bg-brand-600 dark:bg-brand-400'};
function Meter({used,limit,state,label}:{used:number;limit:number|null;state:Level;label:string}){
 const pct=limit?Math.min(100,used/limit*100):0;
 return <div role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={limit??undefined} aria-valuenow={used} className="mt-3 h-2 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800"><div className={'h-full rounded-full '+fill[state]} style={{width:pct+'%'}}/></div>;
}
function Badge({state,exhausted}:{state:Level;exhausted:boolean}){
 if(state==='ok')return null;
 const text=exhausted?'Google 回報已用完':state==='full'?'已達上限':'接近上限';
 return <span className={'ml-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium '+(state==='full'?'bg-brand-50 text-brand-800 dark:bg-brand-950 dark:text-brand-200':'bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-200')}><span aria-hidden="true">{state==='full'?'■':'▲'}</span>{text}</span>;
}
const percent=(used:number,limit:number|null)=>limit?`${Math.round(used/limit*100)}%`:'—';
function KeyCard({k}:{k:YoutubeQuotaKey}){
 const state=level(k.used,k.limit,k.exhausted);
 return <div className={card+' p-4'}>
  <div className="flex flex-wrap items-baseline justify-between gap-x-3"><h3 className="font-medium">{k.label??'未命名 key'}<Badge state={state} exhausted={k.exhausted}/></h3><code className="text-xs text-zinc-500" title="key 雜湊的前 12 碼">{k.fingerprint}</code></div>
  <p className="mt-2 tabular-nums"><strong className="text-xl font-semibold">{count(k.used)}</strong><span className="text-zinc-500"> / {k.limit===null?'未設上限':count(k.limit)}</span><span className="ml-2 text-zinc-500">{percent(k.used,k.limit)}</span></p>
  <Meter used={k.used} limit={k.limit} state={state} label={`${k.label??k.fingerprint} 今日用量`}/>
 </div>;
}
export default function Quota(){
 const [data,setData]=useState<YoutubeQuotaStatus|null>(null),[error,setError]=useState(''),[tick,setTick]=useState(0),[now,setNow]=useState(()=>Date.now());
 useEffect(()=>{const controller=new AbortController();setError('');
  readerFetch<YoutubeQuotaStatus>('/auth/admin/youtube-quota',{signal:controller.signal}).then(v=>{if(!controller.signal.aborted){setData(v);setNow(Date.now());}}).catch(e=>{if(!controller.signal.aborted)setError(accountMessage(e));});
  const timer=setTimeout(()=>setTick(n=>n+1),REFRESH);return()=>{controller.abort();clearTimeout(timer);};},[tick]);
 if(!data)return error?<p role="alert" className={note}>{error}<button className="ml-2 underline" onClick={()=>setTick(n=>n+1)}>重試</button></p>:<p role="status" className={note}>載入中…</p>;
 const shared=level(data.shared.used,data.shared.limit,data.shared.exhausted),comments=level(data.comments.used,data.comments.limit,false);
 const fps=data.keys.map(k=>k.fingerprint),name=(fp:string)=>data.keys.find(k=>k.fingerprint===fp)?.label??fp.slice(0,8);
 return <div className="space-y-6">
  <section aria-labelledby="quota-today" className={card+' p-5'}>
   <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
    <h2 id="quota-today" className="text-lg font-semibold">今日總用量<Badge state={shared} exhausted={data.shared.exhausted}/></h2>
    <p className="text-sm text-zinc-600 dark:text-zinc-400">太平洋時間 {data.quotaDate}・台北 {taipei(data.resetsAt)} 重置（還有 {until(data.resetsAt,now)}）</p>
   </div>
   <p className="mt-3 tabular-nums"><strong className="text-3xl font-semibold tracking-tight">{count(data.shared.used)}</strong><span className="text-zinc-500"> / {count(data.shared.limit)} 單位</span><span className="ml-2 text-zinc-500">{percent(data.shared.used,data.shared.limit)}，剩 {count(Math.max(0,data.shared.limit-data.shared.used))}</span></p>
   <Meter used={data.shared.used} limit={data.shared.limit} state={shared} label="今日總用量"/>
   <p className="mt-3 text-sm text-zinc-600 dark:text-zinc-400 tabular-nums">其中留言抓取 {count(data.comments.used)} / {count(data.comments.limit)}<Badge state={comments} exhausted={false}/></p>
  </section>
  <section aria-labelledby="quota-keys">
   <h2 id="quota-keys" className="text-lg font-semibold">各 key 今日用量</h2>
   {data.keys.length?<div className="mt-3 grid gap-4 sm:grid-cols-2">{data.keys.map(k=><KeyCard key={k.fingerprint} k={k}/>)}</div>:<p className={note}>還沒有分 key 的紀錄；設定每把 key 的上限後，背景工作會開始分別記錄。</p>}
  </section>
  <section aria-labelledby="quota-days">
   <div className="flex flex-wrap items-center justify-between gap-2"><h2 id="quota-days" className="text-lg font-semibold">最近 {data.days.length} 天</h2><button className={button} onClick={()=>setTick(n=>n+1)}>重新整理</button></div>
   <p className={note+' mt-1'}>日期為太平洋時間的額度日。分 key 紀錄從 2026-12-10 開始，之前只有總數。每分鐘自動更新。</p>
   <TableScroller card label="每日 API 額度用量，可左右捲動"><table className={table.nowrap}><thead><tr><th scope="col" className={table.leadHead}>額度日</th><th scope="col" className={table.cell+' text-right'}>總用量</th>{fps.map(fp=><th key={fp} scope="col" className={table.cell+' text-right'}>{name(fp)}</th>)}</tr></thead>
    <tbody>{data.days.map(d=><tr className={table.row} key={d.date}><td className={table.lead}><div className={table.leadBox}><span className={table.leadText}>{d.date}</span></div></td><td className={table.cell+' text-right tabular-nums'}>{count(d.used)}</td>{fps.map(fp=><td key={fp} className={table.cell+' text-right tabular-nums'}>{d.keys[fp]===undefined?'—':count(d.keys[fp])}</td>)}</tr>)}</tbody></table></TableScroller>
  </section>
  <p className="text-xs text-zinc-500">更新於 {taipei(data.generatedAt)}</p>
 </div>;
}
