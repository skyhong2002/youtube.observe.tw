'use client';
import {usePathname} from 'next/navigation';
import {useState} from 'react';
import type {AccountSaveKind} from '../../../../shared/account-contracts';
import {saves,setSave} from '@/lib/reader';
import {loginHref,useSession} from '@/lib/session';
import {accountMessage} from '@/lib/account-client';
import {pill,pillOff} from '@/lib/pill-styles';
import ToggleButton from './ToggleButton';
import {restoreSave} from './restore-save';
/** Unsaving deletes the reader's note on the server, so the button says so and puts the note back when
 * pressed again. `label` names the item for screen readers. A list that reports a failed saves read once,
 * above its rows, turns the per-button copy off with `listError={false}`. */
export default function SaveButton({kind,target,label,listError=true}:{kind:AccountSaveKind;target:string;label?:string;listError?:boolean}){
 const session=useSession(),list=saves.useValue(),path=usePathname(),[busy,setBusy]=useState(false),[error,setError]=useState(''),[dropped,setDropped]=useState<{key:string;note:string}|null>(null),[kept,setKept]=useState<{key:string;note:string}|null>(null);
 if(!session?.enabled)return null;
 if(!session.user)return <a className={pill+' '+pillOff} href={loginHref(path)} title="登入後即可收藏" onClick={e=>{e.currentTarget.href=loginHref(location.pathname+location.search);}}>收藏</a>;
 const saved=list.data?.find(item=>item.kind===kind&&item.target===target),on=!!saved,readError=listError?list.error:'',key=session.user.id+':'+kind+':'+target,lost=!on&&dropped?.key===key?dropped.note:'';
 async function toggle(){setBusy(true);setError('');setKept(null);const memo=saved?.note??'';try{if(on){await setSave(kind,target,false);setDropped(memo?{key,note:memo}:null);}else{
  // This list may be older than another tab's, and a plain save would blank the note stored there.
  const current=await restoreSave({kind,target,note:lost});if(current&&lost&&current.note!==lost)setKept({key,note:lost});setDropped(null);
 }}catch(e){setError(accountMessage(e));}finally{setBusy(false);}}
 return <ToggleButton on={on} busy={busy} ready={!!list.data} text={on?'已收藏':'收藏'} label={label} hint={lost?'註記已一併移除，再按一次收藏可還原。':on&&kept?.key===key?`已在其他頁面收藏，保留那邊的註記。你在這裡移除的註記是：「${kept.note}」`:undefined} error={error||readError} onToggle={()=>void toggle()} onReload={readError?()=>void saves.reload():undefined}/>;
}
