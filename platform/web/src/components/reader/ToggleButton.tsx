'use client';
import {pill,pillOff,pillOn} from '@/lib/pill-styles';
/** The signed-in follow/save switch. While a change is sent it stays focusable and ignores further
 * presses, so keyboard users keep their place; `label` names the item where a list repeats the button. */
export default function ToggleButton({on,busy,ready,text,label,hint,error,onToggle,onReload}:{on:boolean;busy:boolean;ready:boolean;text:string;label?:string;hint?:string;error:string;onToggle:()=>void;onReload?:()=>void}){
 return <span className="inline-flex min-w-0 flex-wrap items-center gap-2"><button type="button" className={pill+' aria-disabled:cursor-wait aria-disabled:opacity-60 '+(on?pillOn:pillOff)} aria-pressed={on} aria-busy={busy||undefined} aria-disabled={busy||undefined} disabled={!ready} onClick={()=>{if(!busy)onToggle();}}>{text}{label&&<span className="sr-only">「{label}」</span>}</button>{hint&&<span role="status" className="text-xs text-zinc-600 dark:text-zinc-400">{hint}</span>}{error&&<span role="alert" className="text-xs text-red-700 dark:text-red-300">{error}{onReload&&<button type="button" className="ml-1 min-h-6 px-1 underline" onClick={onReload}>重試</button>}</span>}</span>;
}
