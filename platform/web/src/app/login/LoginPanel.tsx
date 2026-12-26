'use client';
import Link from 'next/link';
import type {AccountSession} from '../../../../shared/account-contracts';
import {safeNext} from '@/lib/account-client';
import {loginHref,refreshSession,useSessionState} from '@/lib/session';
import {ErrorNotice,LoadingNotice} from '@/components/reader/StateNotice';
import {button,muted,primary} from '@/components/reader/styles';
const errors:Record<string,string>={state:'登入驗證已過期，請重新開始。',cancelled:'已取消登入。',invalid:'無法驗證這次登入，請重新開始。',failed:'登入暫時無法完成，請稍後重試。'};
const GoogleMark=()=><svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true">
        <path
          fill="#FFC107"
          d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.6-.4-3.9z"
        />
        <path
          fill="#FF3D00"
          d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"
        />
        <path
          fill="#4CAF50"
          d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"
        />
        <path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z" />
      </svg>;
/** Every state of /login. `error` is a code from the sign-in callback: unknown codes get a general sentence
 * and are never echoed. A visitor who is signed in by now does not need the earlier failure. */
export function LoginView({state,next='/my',error,onRetry}:{state:{session:AccountSession|null;loading:boolean;error:string};next?:string;error?:string;onRetry?:()=>void}){
 const {session}=state,target=safeNext(next),failure=error&&!session?.user?(Object.hasOwn(errors,error)?errors[error]:'登入未完成，請重新開始。'):'';
 return <div className="mt-6">
  {failure&&<p role={error==='cancelled'?'status':'alert'} className={'mb-4 text-sm '+(error==='cancelled'?muted:'text-red-700 dark:text-red-300')}>{failure}</p>}
  {state.loading&&!session?<LoadingNotice>正在確認登入狀態…</LoadingNotice>
  :state.error?<ErrorNotice message={state.error} onRetry={onRetry}/>
  :!session?.enabled?<p className={'text-sm '+muted}>登入功能尚未開放，公開觀測仍可瀏覽。<Link className="ml-1 underline underline-offset-4" href="/">回首頁</Link></p>
  :session.user?<div><p className="break-words text-sm">你已經以 <span className="break-all font-medium">{session.user.email}</span> 登入。</p><div className="mt-4 flex flex-wrap gap-2">{target!=='/my'&&<Link href={target} prefetch={false} className={primary}>繼續前往原本的頁面</Link>}<Link href="/my" className={target==='/my'?primary:button}>前往我的動態</Link></div></div>
  :<><a href={loginHref(next)} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm font-medium hover:bg-zinc-50 sm:w-auto dark:border-zinc-700 dark:bg-zinc-900 dark:hover:bg-zinc-800"><GoogleMark/>使用 Google 登入</a>{target!=='/my'&&<p className={'mt-3 text-sm '+muted}>登入後會回到你原本的頁面。</p>}</>}
 </div>;
}
export default function LoginPanel({next='/my',error}:{next?:string;error?:string}){const state=useSessionState();return <LoginView state={state} next={next} error={error} onRetry={()=>void refreshSession()}/>;}
