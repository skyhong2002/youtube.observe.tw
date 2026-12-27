'use client';
import {useEffect,useId,useRef,type ReactNode} from 'react';
import {button,card,danger,muted,primary} from './styles';
/** Inline confirmation. It takes focus (and scrolls into view) when it opens, Escape cancels, and focus
 * goes back to the control that opened it. The confirm button is never focused for the user. */
export default function ConfirmPanel({title,children,confirmLabel,cancelLabel='取消',busy=false,error='',onConfirm,onCancel,className=''}:{title:string;children?:ReactNode;confirmLabel:string;cancelLabel?:string;busy?:boolean;error?:string;onConfirm:()=>void;onCancel:()=>void;className?:string}){
 const panel=useRef<HTMLDivElement>(null),opener=useRef<HTMLElement|null>(null),id=useId();
 useEffect(()=>{
  const active=document.activeElement;
  if(active instanceof HTMLElement&&!panel.current?.contains(active))opener.current=active;
  panel.current?.focus();
  return()=>{const now=document.activeElement;if((!now||now===document.body)&&opener.current?.isConnected)opener.current.focus();};
 },[]);
 return <div ref={panel} tabIndex={-1} role="group" aria-labelledby={id} aria-busy={busy||undefined} className={card+' scroll-my-24 border-zinc-400 p-4 dark:border-zinc-600 '+className} onKeyDown={e=>{if(e.key==='Escape'&&!busy){e.stopPropagation();onCancel();}}}>
  <p id={id} className="mb-0 break-words font-medium">{title}</p>
  {children&&<div className={'mt-1 '+muted}>{children}</div>}
  {error&&<p role="alert" className={'mb-0 mt-2 '+danger}>{error}</p>}
  <div className="mt-3 flex flex-wrap gap-2"><button type="button" className={primary} disabled={busy} onClick={onConfirm}>{busy?'處理中…':confirmLabel}</button><button type="button" className={button} disabled={busy} onClick={onCancel}>{cancelLabel}</button></div>
 </div>;
}
