'use client';
import Link from 'next/link';
import TargetLink from '../TargetLink';
import {useEffect,useId,useRef,useState} from 'react';
import type {AccountSave} from '../../../../../shared/account-contracts';
import {saves,setSave} from '@/lib/reader';
import {dateTime} from '@/lib/format';
import {restoreSave} from '@/components/reader/restore-save';
import {accountMessage} from '@/lib/account-client';
import ConfirmPanel from '@/components/reader/ConfirmPanel';
import {EmptyNotice,ErrorNotice,LoadingNotice} from '@/components/reader/StateNotice';
import UndoNotice from '@/components/reader/UndoNotice';
import {button,card,danger,field,muted,primary} from '@/components/reader/styles';
const NOTE_MAX=500;
export default function Saved(){
 const state=saves.useValue(),heading=useRef<HTMLHeadingElement>(null),[removed,setRemoved]=useState<AccountSave|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[kept,setKept]=useState<AccountSave|null>(null);
 const latest=useRef<AccountSave|null>(null);
 const close=()=>{latest.current=null;setRemoved(null);setKept(null);setError('');heading.current?.focus();};
 async function undo(){if(!removed)return;setBusy(true);setError('');try{const current=await restoreSave(removed);
  if(latest.current!==removed)return;
  if(current&&current.note!==removed.note)setKept(current);else close();
 }catch(e){if(latest.current===removed)setError(accountMessage(e));}finally{setBusy(false);}}
 return <div>
  <h2 ref={heading} tabIndex={-1} className="text-lg font-semibold">收藏{state.data&&<span className={'ml-2 text-sm font-normal tabular-nums '+muted}>{state.data.length} 筆</span>}</h2>
  {removed&&<UndoNotice key={removed.kind+':'+removed.target} message={undoMessage(removed,kept!==null)} busy={busy} error={error} onUndo={removed.available&&!kept?()=>void undo():undefined} onClose={close}/>}
  {state.error&&<ErrorNotice message={state.error} onRetry={()=>void saves.reload()}/>}
  {!state.data?!state.error&&<LoadingNotice/>:!state.data.length?<EmptyNotice title="還沒有收藏" actions={<Link className={primary} href="/videos">瀏覽影片</Link>}>在影片頁按「收藏」，之後就能在這裡找到並加上註記。</EmptyNotice>:<ul className={card+' mt-4 divide-y divide-zinc-200 dark:divide-zinc-800'}>{state.data.map(item=><SavedRow key={item.kind+':'+item.target} item={item} onRemoved={()=>{latest.current=item;setError('');setKept(null);setRemoved(item);}}/>)}</ul>}
 </div>;
}
/** With `kept`, the item was saved again elsewhere: that note stays, and the one removed here is shown so it is not lost. */
export function undoMessage(removed:Pick<AccountSave,'label'|'target'|'note'|'available'>,kept:boolean){
 const name=`「${removed.label||removed.target}」`;
 if(kept)return `${name}已在其他頁面重新收藏，保留那邊目前的註記。`+(removed.note?`你在這裡移除的註記是：「${removed.note}」`:'');
 return `已取消收藏${name}${removed.available&&removed.note?'，復原會一併還原註記':''}。`;
}
export function SavedRow({item,onRemoved}:{item:AccountSave;onRemoved:()=>void}){
 const [editing,setEditing]=useState(false),[text,setText]=useState(item.note),[busy,setBusy]=useState(false),[error,setError]=useState(''),[confirming,setConfirming]=useState(false);
 const area=useRef<HTMLTextAreaElement>(null),edit=useRef<HTMLButtonElement>(null),wasEditing=useRef(false),id=useId(),name=item.label||item.target;
 // Opening the editor moves into it; saving or cancelling returns to the button that opened it.
 useEffect(()=>{if(editing)area.current?.focus();else if(wasEditing.current)edit.current?.focus();wasEditing.current=editing;},[editing]);
 async function run(saved:boolean,note?:string){setBusy(true);setError('');try{await setSave(item.kind,item.target,saved,note);if(saved)setEditing(false);else onRemoved();}catch(e){setError(accountMessage(e));}finally{setBusy(false);}}
 const cancel=()=>{setEditing(false);setError('');};
 return <li className="px-3 py-3">
  <p className={'text-xs '+muted}>{item.kind==='video'?'影片':'事件'} · 收藏於 <time dateTime={item.createdAt}>{dateTime(item.createdAt)}</time></p>
  {item.available?<TargetLink className="mt-1" href={(item.kind==='video'?'/videos/':'/events/')+encodeURIComponent(item.target)} videoId={item.kind==='video'?item.target:null} label={item.label} source={item.kind==='video'?item.sourceChannel:null}/>:<p className={'mt-1 break-words '+muted}>{name}（來源目前無法使用，恢復前不能修改註記）</p>}
  {editing?<form className="mt-3 grid gap-2" aria-busy={busy||undefined} onSubmit={e=>{e.preventDefault();if(!busy)void run(true,text);}} onKeyDown={e=>{if(e.key==='Escape'&&!e.nativeEvent.isComposing&&!busy&&text===item.note)cancel();}}>
    <label htmlFor={id} className="font-medium">註記</label>
    <textarea ref={area} id={id} aria-describedby={id+'-hint'} aria-invalid={error?true:undefined} className={field+' w-full'} rows={3} maxLength={NOTE_MAX} readOnly={busy} value={text} onChange={e=>setText(e.target.value)}/>
    <p id={id+'-hint'} className={'text-xs tabular-nums '+muted}>只有你看得到。{text.length} / {NOTE_MAX} 字；清空後儲存會移除註記。</p>
    <div className="flex flex-wrap gap-2"><button type="submit" className={primary} disabled={busy}>{busy?'儲存中…':'儲存註記'}</button><button type="button" className={button} disabled={busy} onClick={cancel}>取消</button></div>
   </form>
  :<>{item.note&&<p className="mt-2 whitespace-pre-wrap break-words rounded bg-amber-50 px-2 py-1 dark:bg-amber-950/40">{item.note}</p>}
   <div className="mt-3 flex flex-wrap gap-2">
    <button ref={edit} type="button" className={button} disabled={busy||!item.available} onClick={()=>{setText(item.note);setError('');setEditing(true);}}>{item.note?'修改註記':'加註記'}<span className="sr-only">：{name}</span></button>
    <button type="button" className={button} disabled={busy} aria-expanded={item.available?undefined:confirming} onClick={()=>item.available?void run(false):setConfirming(true)}>{busy?'處理中…':'取消收藏'}<span className="sr-only">：{name}</span></button>
   </div></>}
  {confirming?<ConfirmPanel className="mt-3" title={`取消收藏「${name}」？`} confirmLabel="確認取消收藏" cancelLabel="保留收藏" busy={busy} error={error} onConfirm={()=>void run(false)} onCancel={()=>{setConfirming(false);setError('');}}>來源目前無法使用，取消後要等來源恢復才能再收藏{item.note?'，註記也會一併刪除':''}。</ConfirmPanel>:error&&<p role="alert" className={'mt-2 '+danger}>{error}</p>}
 </li>;
}
