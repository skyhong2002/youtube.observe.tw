'use client';
import Link from 'next/link';
import {ChannelAvatar} from '@/components/ChannelAvatar';
import ConfirmPanel from '@/components/reader/ConfirmPanel';
import {EmptyNotice,ErrorNotice,LoadingNotice} from '@/components/reader/StateNotice';
import UndoNotice from '@/components/reader/UndoNotice';
import {button,card,danger,link,muted,primary} from '@/components/reader/styles';
import {useRef,useState} from 'react';
import type {AccountFollow} from '../../../../../shared/account-contracts';
import {FOLLOW_NOUN,follows,setFollow} from '@/lib/reader';
import {accountMessage} from '@/lib/account-client';
const FOLLOWS_MAX=200;
export default function Following(){
 const state=follows.useValue(),heading=useRef<HTMLHeadingElement>(null),[removed,setRemoved]=useState<AccountFollow|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const close=()=>{setRemoved(null);setError('');heading.current?.focus();};
 async function undo(){if(!removed)return;setBusy(true);setError('');try{await setFollow(removed.kind,removed.target,true);close();}catch(e){setError(accountMessage(e));}finally{setBusy(false);}}
 return <div>
  <h2 ref={heading} tabIndex={-1} className="text-lg font-semibold">追蹤清單{state.data&&<span className={'ml-2 text-sm font-normal tabular-nums '+muted}>{state.data.length} / {FOLLOWS_MAX}</span>}</h2>
  <p className={'mt-2 text-sm '+muted}>到<Link className={'mx-1 '+link} href="/channels">頻道</Link>或<Link className={'mx-1 '+link} href="/keywords">共同標籤</Link>頁按「追蹤」，便會加入我的動態。最多追蹤 {FOLLOWS_MAX} 個來源。</p>
  {removed&&<UndoNotice key={removed.kind+':'+removed.target} message={`已取消追蹤「${removed.label||removed.target}」。`} busy={busy} error={error} onUndo={removed.available?()=>void undo():undefined} onClose={close}/>}
  {state.error&&<ErrorNotice message={state.error} onRetry={()=>void follows.reload()}/>}
  {!state.data?!state.error&&<LoadingNotice/>:!state.data.length?<EmptyNotice title="還沒有追蹤任何來源" actions={<><Link className={primary} href="/channels">瀏覽頻道</Link><Link className={button} href="/keywords">瀏覽標籤</Link></>}>追蹤之後，可以在這裡管理。</EmptyNotice>:<ul className={card+' mt-4 divide-y divide-zinc-200 dark:divide-zinc-800'}>{state.data.map(item=><FollowingRow key={item.kind+':'+item.target} item={item} onRemoved={()=>{setError('');setRemoved(item);}}/>)}</ul>}
 </div>;
}
export function FollowingRow({item,onRemoved}:{item:AccountFollow;onRemoved:()=>void}){
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[confirming,setConfirming]=useState(false),name=item.label||item.target;
 const href=item.kind==='channel'?'/channels/'+encodeURIComponent(item.target):item.kind==='tag'?'/keywords/'+encodeURIComponent(item.target)+'/videos':'/events/'+encodeURIComponent(item.target);
 async function remove(){setBusy(true);setError('');try{await setFollow(item.kind,item.target,false);onRemoved();}catch(e){setError(accountMessage(e));}finally{setBusy(false);}}
 // An unavailable source cannot be followed again, so removing it asks first instead of offering undo.
 return <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-3">
  <span className={'shrink-0 text-xs '+muted}>{FOLLOW_NOUN[item.kind]}</span>{item.kind==='channel'&&<ChannelAvatar avatar={item.avatar} title={name} size={28}/>}
  {item.available?<Link className="min-w-0 flex-1 basis-32 break-words font-medium hover:underline" href={href}>{name}</Link>:<span className="min-w-0 flex-1 basis-32 break-words">{name}<span className={'block text-xs '+muted}>來源目前無法使用</span></span>}
  <button type="button" className={button} disabled={busy} aria-expanded={item.available?undefined:confirming} onClick={()=>item.available?void remove():setConfirming(true)}>{busy?'處理中…':'取消追蹤'}<span className="sr-only">「{name}」</span></button>
  {confirming?<ConfirmPanel className="w-full" title={`取消追蹤「${name}」？`} confirmLabel="確認取消追蹤" busy={busy} error={error} onConfirm={()=>void remove()} onCancel={()=>{setConfirming(false);setError('');}}>來源目前無法使用，取消後要等來源恢復才能再追蹤。</ConfirmPanel>:error&&<p role="alert" className={'w-full '+danger}>{error}</p>}
 </li>;
}
