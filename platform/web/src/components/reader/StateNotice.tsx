import type {ReactNode} from 'react';
import {button,card,danger,muted,note} from './styles';
/** The states every private page shares. No hooks, so they render in SSR tests. */
export function LoadingNotice({children='載入中…'}:{children?:ReactNode}){return <p role="status" className={note}>{children}</p>;}
/** What failed and how to recover. Only the message is announced; the retry button is a separate stop. */
export function ErrorNotice({message,onRetry,retryLabel='重試',busy=false,className='mt-4',children}:{message:string;onRetry?:()=>void;retryLabel?:string;busy?:boolean;className?:string;children?:ReactNode}){
 return <div className={'flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-red-200 bg-red-50 p-3 dark:border-red-900 dark:bg-red-950/30 '+className}>
  <svg aria-hidden="true" width="20" height="20" className="shrink-0 text-red-700 dark:text-red-300" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 6v8m0 2v2"/></svg>
  <p role="alert" className={'mb-0 min-w-0 break-words '+danger}>{message}</p>
  {onRetry&&<button type="button" className={button} disabled={busy} onClick={onRetry}>{retryLabel}</button>}
  {children}
 </div>;
}
/** Nothing to show yet, with the next step. */
export function EmptyNotice({title,children,actions}:{title:string;children?:ReactNode;actions?:ReactNode}){
 return <div className={card+' mt-4 px-4 py-6'}>
  <p className="mb-0 font-medium">{title}</p>
  {children&&<p className={'mb-0 mt-1 '+muted}>{children}</p>}
  {actions&&<div className="mt-4 flex flex-wrap gap-2">{actions}</div>}
 </div>;
}
