'use client';
import {useRef,useState} from 'react';
import {button,field} from './styles';
/** A value shown once (RSS address, API key). It only lives in the parent's state. A blocked clipboard
 * selects the text instead of raising a page error, so nothing offers to reload and lose the value. */
export default function OneTimeSecret({value,title,label,closeLabel,onClose}:{value:string;title:string;label:string;closeLabel:string;onClose:()=>void}){
 const input=useRef<HTMLInputElement>(null),[copy,setCopy]=useState<'idle'|'copied'|'failed'>('idle');
 async function run(){try{await navigator.clipboard.writeText(value);setCopy('copied');}catch{setCopy('failed');input.current?.focus();input.current?.select();}}
 return <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 dark:border-amber-800 dark:bg-amber-950/40">
  <p role="status" className="mb-0 text-sm font-medium">{title}</p>
  <div className="mt-2 flex flex-wrap items-center gap-2">
   <input ref={input} readOnly value={value} aria-label={label} autoComplete="off" spellCheck={false} className={field+' w-full max-w-xl font-mono'} onFocus={e=>e.target.select()}/>
   <button type="button" className={button} onClick={()=>void run()}>{copy==='copied'?'已複製':'複製'}</button>
   <button type="button" className={button} onClick={onClose}>{closeLabel}</button>
  </div>
  <p role="status" className={copy==='idle'?'sr-only':'mb-0 mt-2 text-sm'}>{copy==='copied'?'已複製到剪貼簿。':copy==='failed'?'瀏覽器不允許自動複製。內容已選取，請手動複製。':''}</p>
 </div>;
}
