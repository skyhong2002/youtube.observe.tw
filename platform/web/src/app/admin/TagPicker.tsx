'use client';
import {useState} from 'react';
import {pill,pillOff,pillOn} from '@/lib/pill-styles';
import {button,danger,field,muted} from '@/components/reader/styles';
import {normalizeTagName} from '../../../../shared/channel-admin';
import {submitChannelRequest} from '@/lib/channel-admin-client';
import {accountMessage} from '@/lib/account-client';
import type {ChannelTagOption} from '@/lib/channel-tag-options';
type Tag=ChannelTagOption;

/** Pick categories by name; a pressed pill is a category the channel will carry. The chosen names are also
 * listed as text, because the search hides pressed pills that do not match. */
export function TagPicker({tags,selected,onToggle,label,onQueued,disabled=false}:{tags:Tag[];disabled?:boolean;selected:ReadonlySet<number>;onToggle:(id:number)=>void;label:string;onQueued?:()=>void}){
 const [query,setQuery]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
 const name=normalizeTagName(query),exists=tags.some(t=>t.name.toLocaleLowerCase()===name?.toLocaleLowerCase());
 async function create(){
  if(!name||exists||busy||!onQueued)return;setBusy(true);setError('');
  try{await submitChannelRequest({kind:'create-tag',name});setMessage(`已送出建立「${name}」，約 1 分鐘後會出現在清單；選取後再儲存到頻道。`);onQueued();}
  catch(e){setError(accountMessage(e));}finally{setBusy(false);}
 }
 const search=query.normalize('NFC').replace(/\s+/g,' ').trim().toLocaleLowerCase();
 const shown=tags.filter(t=>t.name.normalize('NFC').toLocaleLowerCase().includes(search));
 const chosen=tags.filter(t=>selected.has(t.id));
 return <div className="grid min-w-0 gap-2"><input type="search" className={field+' w-full'} aria-label={`搜尋${label}`} placeholder="搜尋或輸入新標籤名稱" value={query} onChange={e=>{setQuery(e.target.value);setMessage('');setError('');}}/><div className="flex flex-wrap gap-2" role="group" aria-label={label}>
  {shown.map(t=><button type="button" key={t.id} disabled={disabled} aria-pressed={selected.has(t.id)} className={pill+' max-w-full whitespace-normal! py-1 text-left [overflow-wrap:anywhere] '+(selected.has(t.id)?pillOn:pillOff)} onClick={()=>onToggle(t.id)}>{t.name}<span className="text-xs tabular-nums opacity-70" aria-label={`${t.channelCount??0} 個頻道`}>{t.channelCount??0}</span></button>)}
  {!shown.length&&<p role="status" className={'mb-0 text-xs '+muted}>沒有符合的標籤{onQueued&&name?'，可以在下方建立':''}。</p>}
 </div>{chosen.length>0&&<p className={'mb-0 break-words text-xs '+muted}>已選 {chosen.length} 個：{chosen.map(t=>t.name).join('、')}</p>}{onQueued&&name&&!exists&&<button type="button" className={button+' w-fit'} disabled={busy||Boolean(message)} onClick={()=>void create()}>{busy?'送出中…':`建立「${name}」標籤`}</button>}{onQueued&&query.trim()&&!name&&<p role="alert" className={'mb-0 '+danger}>標籤名稱最多 32 字，不能包含控制字元。</p>}{message&&<p role="status" className={'mb-0 text-xs '+muted}>{message}</p>}{error&&<p role="alert" className={'mb-0 '+danger}>{error}</p>}</div>;
}
