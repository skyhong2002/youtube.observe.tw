'use client';
import {useEffect,useRef,useState} from 'react';
import {readerFetch} from '@/lib/reader';
import {dateTime} from '@/lib/format';
import {AccountError,accountMessage} from '@/lib/account-client';
import ConfirmPanel from '@/components/reader/ConfirmPanel';
import OneTimeSecret from '@/components/reader/OneTimeSecret';
import {ErrorNotice,LoadingNotice} from '@/components/reader/StateNotice';
import {button,muted,primary} from '@/components/reader/styles';
import {parseIssuedFeed,settledText,unconfirmed,unconfirmedText,type Change,type FeedStatus,type Unconfirmed} from './feed-status';
const confirmText:Record<Change,{title:string;body:string;confirm:string}>={
 POST:{title:'換一個私人 RSS 網址？',body:'舊網址會立即失效，已訂閱的閱讀器要改用新網址。',confirm:'確認換網址'},
 DELETE:{title:'停用私人 RSS？',body:'現有網址會立即失效，RSS 閱讀器將讀不到資料。之後可以再建立新網址。',confirm:'確認停用'},
};
export default function Settings(){
 const [status,setStatus]=useState<FeedStatus|null>(null),[fresh,setFresh]=useState(''),[error,setError]=useState(''),[done,setDone]=useState(''),[busy,setBusy]=useState(false),[retry,setRetry]=useState(0),[confirming,setConfirming]=useState<Change|null>(null);
 // Set while the result of a change is not known: no status is claimed and no change offered until it was read again.
 const [open,setOpen]=useState<Unconfirmed|null>(null),pending=useRef<Unconfirmed|null>(null),notice=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  const controller=new AbortController();setBusy(true);
  void readerFetch<FeedStatus>('/auth/me/feed-token',{signal:controller.signal}).then(data=>{
   if(controller.signal.aborted)return;
   const now={active:data.active,createdAt:data.createdAt};setStatus(now);
   if(pending.current){setDone(settledText(pending.current,now));pending.current=null;setOpen(null);}
  }).catch(e=>{if(!controller.signal.aborted)setError(accountMessage(e));}).finally(()=>{if(!controller.signal.aborted)setBusy(false);});
  return()=>controller.abort();
 },[retry]);
 // The confirmation that held the focus is gone; the notice that replaces it takes over.
 useEffect(()=>{if(open)notice.current?.focus();},[open]);
 async function run(method:Change){
  if(!status)return;
  const shown=fresh;setBusy(true);setError('');setDone('');
  // The shown address may stop working the moment this is sent, even if the answer is lost.
  setFresh('');
  try{
   if(method==='POST'){const data=parseIssuedFeed(await readerFetch<unknown>('/auth/me/feed-token',{method}));if(!data)throw new AccountError('ACCOUNT_UNAVAILABLE');setFresh(data.url);setStatus({active:true,createdAt:data.createdAt});}
   else{await readerFetch('/auth/me/feed-token',{method});setStatus({active:false,createdAt:null});setDone('已停用私人 RSS，舊網址不再有效。');}
   setConfirming(null);
  }catch(e){
   const lost=unconfirmed(e,method,status);
   if(lost){pending.current=lost;setOpen(lost);setConfirming(null);}
   else{setFresh(shown);setError(accountMessage(e));}
  }finally{setBusy(false);}
 }
 const reload=()=>{setError('');setRetry(n=>n+1);};
 return <section aria-labelledby="private-rss">
  <h2 id="private-rss" className="text-lg font-semibold">私人 RSS</h2>
  <p className={'mt-2 text-sm '+muted}>把「我的動態」訂閱到 RSS 閱讀器，有新的影片或事件時就會看到。網址本身就是鑰匙，不要公開分享；外流時按「換一個網址」，舊網址立刻失效。</p>
  {open&&<div ref={notice} tabIndex={-1}><ErrorNotice message={unconfirmedText(open.method)+(error?`這次也沒有讀到狀態：${error}`:'')} onRetry={reload} retryLabel={busy?'讀取中…':'重新讀取狀態'} busy={busy}/></div>}
  {error&&!confirming&&!open&&<ErrorNotice message={error} onRetry={reload} retryLabel="重新讀取狀態" busy={busy}/>}
  {!status&&!error&&<LoadingNotice/>}
  {fresh&&<OneTimeSecret key={status?.createdAt??''} value={fresh} label="私人 RSS 網址" title="新的網址只顯示這一次，請現在複製保存。" closeLabel="我已保存，關閉" onClose={()=>setFresh('')}/>}
  {status&&!open&&<div className="mt-4 space-y-3">
   <p role="status" className={'text-sm '+muted}>{done||(status.active?'私人 RSS 已啟用。既有網址無法再次顯示；需要時請換一個網址。':'私人 RSS 尚未啟用。')}{status.createdAt&&<> 目前的網址建立於 <time dateTime={status.createdAt}>{dateTime(status.createdAt)}</time>。</>}</p>
   <div className="flex flex-wrap gap-2">
    <button type="button" className={status.active?button:primary} disabled={busy} aria-expanded={status.active?confirming==='POST':undefined} onClick={()=>{setError('');setDone('');if(status.active)setConfirming('POST');else void run('POST');}}>{busy&&!confirming?'處理中…':status.active?'換一個網址':'建立私人 RSS 網址'}</button>
    {status.active&&<button type="button" className={button} disabled={busy} aria-expanded={confirming==='DELETE'} onClick={()=>{setError('');setDone('');setConfirming('DELETE');}}>停用</button>}
   </div>
   {confirming&&<ConfirmPanel key={confirming} title={confirmText[confirming].title} confirmLabel={confirmText[confirming].confirm} busy={busy} error={error} onConfirm={()=>void run(confirming)} onCancel={()=>{setConfirming(null);setError('');}}>{confirmText[confirming].body}</ConfirmPanel>}
  </div>}
 </section>;
}
