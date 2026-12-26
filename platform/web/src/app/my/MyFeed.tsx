'use client';
import Link from 'next/link';
import TargetLink from './TargetLink';
import {useEffect,useState} from 'react';
import type {AccountFeed} from '../../../../shared/account-contracts';
import {follows,readerFetch,saves} from '@/lib/reader';
import {dateTime} from '@/lib/format';
import {accountMessage} from '@/lib/account-client';
import SaveButton from '@/components/reader/SaveButton';
import {EmptyNotice,ErrorNotice,LoadingNotice} from '@/components/reader/StateNotice';
import {button,card,link,muted,primary} from '@/components/reader/styles';
/** An empty feed means two different things: nothing is followed yet, or the followed sources were quiet.
 * `followCount` is null until (or unless) the follow list can be read. */
export function FeedEmpty({followCount}:{followCount:number|null}){
 const browse=<><Link className={followCount===0?primary:button} href="/channels">瀏覽頻道</Link><Link className={button} href="/keywords">瀏覽標籤</Link></>;
 if(followCount===0)return <EmptyNotice title="還沒有追蹤任何來源" actions={browse}>在頻道或標籤頁按「追蹤」，最近的影片就會出現在這裡。</EmptyNotice>;
 return <EmptyNotice title="這段期間沒有符合追蹤條件的動態" actions={<><Link className={button} href="/my/following">查看追蹤清單</Link>{browse}</>}>{followCount?`目前追蹤 ${followCount} 個來源。`:''}可以稍後再看，或多追蹤幾個來源。</EmptyNotice>;
}
export function FeedList({feed,listError=true}:{feed:AccountFeed;listError?:boolean}){
 return <ul className={card+' divide-y divide-zinc-200 dark:divide-zinc-800'}>{feed.items.map(item=><li key={item.kind+':'+item.target} className="px-3 py-3"><p className={'text-xs '+muted}>{item.kind==='video'?'影片':'事件'} · <time dateTime={item.updatedAt??item.publishedAt}>{dateTime(item.updatedAt??item.publishedAt)}</time></p><div className="mt-1 flex flex-col items-start gap-2 sm:flex-row sm:justify-between sm:gap-3"><TargetLink href={(item.kind==='video'?'/videos/':'/events/')+encodeURIComponent(item.target)} videoId={item.kind==='video'?item.target:null} label={item.title} source={item.kind==='video'?item.sourceChannel:null} className="max-w-full"/><SaveButton kind={item.kind} target={item.target} label={item.title} listError={listError}/></div></li>)}</ul>;
}
export default function MyFeed(){
 const [feed,setFeed]=useState<AccountFeed|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(true),[retry,setRetry]=useState(0),followed=follows.useValue(),saved=saves.useValue();
 // A failed refresh keeps the items already on screen and says they are not the latest.
 useEffect(()=>{const controller=new AbortController();setError('');setBusy(true);void readerFetch<AccountFeed>('/auth/me/feed',{signal:controller.signal}).then(data=>{if(!controller.signal.aborted)setFeed(data);}).catch(e=>{if(!controller.signal.aborted)setError(accountMessage(e));}).finally(()=>{if(!controller.signal.aborted)setBusy(false);});return()=>controller.abort();},[retry]);
 const reload=()=>setRetry(n=>n+1);
 if(!feed)return error?<ErrorNotice message={error} onRetry={reload}/>:<LoadingNotice/>;
 return <div className="space-y-5" aria-busy={busy||undefined}>
  <div>
   <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-semibold">近七天的動態</h2><button type="button" className={button} disabled={busy} onClick={reload}>{busy?'更新中…':'重新整理'}</button></div>
   <p className={'mt-2 text-sm '+muted}>追蹤的頻道、標籤與事件，最多顯示 {feed.coverage.limit} 筆。<Link className={link} href="/my/following">管理追蹤</Link></p>
   {feed.coverage.status!=='available'&&<p role="status" className={'mt-2 text-sm '+muted}>{feed.coverage.status==='changed'?'詞彙版本正在更新，標籤動態可能暫時不完整。':'維護詞彙暫時無法讀取，標籤動態暫不提供。'}頻道與事件仍依來源觀測。</p>}
   {error&&<ErrorNotice className="mt-3" message={`無法更新，以下是先前載入的內容。${error}`} onRetry={reload} busy={busy}/>}
   {saved.error&&feed.items.length>0&&<ErrorNotice className="mt-3" message={`收藏狀態無法讀取，收藏按鈕暫時不能使用。${saved.error}`} onRetry={()=>void saves.reload()}/>}
  </div>
  {feed.items.length?<FeedList feed={feed} listError={false}/>:<FeedEmpty followCount={followed.data?.length??null}/>}
 </div>;
}
