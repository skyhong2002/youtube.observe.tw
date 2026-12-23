'use client';
import Link from 'next/link';
import type {ReactNode} from 'react';
import type {AccountSession} from '../../../../shared/account-contracts';
import {loginHref,refreshSession,useSessionState} from '@/lib/session';
import {EmptyNotice,ErrorNotice,LoadingNotice} from '@/components/reader/StateNotice';
import {button,primary} from '@/components/reader/styles';
type GateState={session:AccountSession|null;loading:boolean;error:string};
/** What stands in place of the page, or null when this session may open it. Everything but a verified
 * session (of the right role) gets a notice; the server still authorizes every request on its own. */
export function gateNotice(state:GateState,next:string,admin:boolean,onRetry:()=>void):ReactNode|null{
 const {session}=state,home=<Link className={button} href="/">回首頁看公開觀測</Link>;
 if(state.loading&&!session)return <div className="my-4 flex flex-wrap items-center gap-x-4 gap-y-2"><LoadingNotice>載入中…正在確認登入狀態，若 12 秒內無回應可重試。</LoadingNotice>{home}</div>;
 if(state.error)return <ErrorNotice message={state.error} onRetry={onRetry}>{home}</ErrorNotice>;
 if(!session?.enabled)return <EmptyNotice title="登入功能尚未開放" actions={home}>公開觀測不需要登入，仍可瀏覽。</EmptyNotice>;
 if(!session.user)return admin
  ?<EmptyNotice title="請先登入管理員帳號" actions={<a className={primary} href={loginHref(next)}>使用 Google 登入</a>}>管理後台只開放給管理員。登入後會回到這一頁。</EmptyNotice>
  :<EmptyNotice title="登入後就能使用這一頁" actions={<><a className={primary} href={loginHref(next)}>使用 Google 登入</a>{home}</>}>可以追蹤頻道、標籤與事件，集中在「我的動態」或用私人 RSS 訂閱；也能收藏影片與事件，加上自己的註記。登入後會回到這一頁。</EmptyNotice>;
 if(admin&&session.user.role!=='admin')return <div role="alert"><EmptyNotice title="這項功能需要管理員身分" actions={<><Link className={primary} href="/my">前往我的動態</Link><a className={button} href={loginHref(next)}>改用其他帳號登入</a></>}>目前登入的是 <span className="break-all">{session.user.email}</span>（讀者）。需要權限時，請現有的管理員在「帳號」頁調整。</EmptyNotice></div>;
 return null;
}
export default function ReaderGate({next,children,admin=false}:{next:string;children:ReactNode;admin?:boolean}){
 const state=useSessionState(),notice=gateNotice(state,next,admin,()=>void refreshSession());
 return notice??<div key={state.session!.user!.id}>{children}</div>;
}
