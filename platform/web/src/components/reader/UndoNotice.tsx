'use client';
import {useEffect,useRef} from 'react';
import {button,card,danger} from './styles';
/** Shown after a row is removed. The row held the focus, so this takes it over and offers the way back. */
export default function UndoNotice({message,busy,error,onUndo,onClose}:{message:string;busy:boolean;error:string;onUndo?:()=>void;onClose:()=>void}){
 const box=useRef<HTMLDivElement>(null);
 useEffect(()=>{box.current?.focus();},[]);
 return <div ref={box} tabIndex={-1} className={card+' mt-4 flex scroll-my-24 flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2'}>
  <p role="status" className="mb-0 min-w-0 flex-1 basis-48 break-words">{message}</p>
  <div className="flex flex-wrap gap-2">{onUndo&&<button type="button" className={button} disabled={busy} onClick={onUndo}>{busy?'處理中…':'復原'}</button>}<button type="button" className={button} disabled={busy} onClick={onClose}>關閉</button></div>
  {error&&<p role="alert" className={'mb-0 w-full '+danger}>{error}</p>}
 </div>;
}
