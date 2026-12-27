'use client';
import {useEffect,useRef,useState,type MouseEvent} from 'react';
import type {AccountUserInfo,AccountUsers} from '../../../../../shared/account-contracts';
import type {AccountActivity,AccountActivityList} from '../../../../../shared/manage-contracts';
import Avatar from '@/components/Avatar';
import {readerFetch} from '@/lib/reader';
import {AccountError,accountMessage} from '@/lib/account-client';
import {count,dateTime} from '@/lib/format';
import {useSession} from '@/lib/session';
import {table} from '@/lib/table-styles';
import ConfirmPanel from '@/components/reader/ConfirmPanel';
import {ErrorNotice,LoadingNotice} from '@/components/reader/StateNotice';
import {button,field,muted,textButton} from '@/components/reader/styles';
import SortTable,{type SortColumn} from '../SortTable';
import {STAR_NOTE,accountMatches,accountName,roleChange,roleLabel,roleLock} from './access';
export type UserRow=AccountUserInfo&{activity:AccountActivity|null};
const WEEK=7*86400000;
export const interactions=(a:AccountActivity|null)=>a?a.follows+a.saves+a.apiKeys+(a.feed?1:0):null;
export const contributions=(a:AccountActivity|null)=>a?a.editorial.event+a.editorial.nomination+a.editorial.decision+a.keywordReviews+a.roleChanges:null;
/** Latest action or login, whichever is newer; logins alone still count as being around. */
export const lastSeen=(row:UserRow)=>{const at=row.activity?.lastActiveAt;return at&&at>row.lastLoginAt?at:row.lastLoginAt;};
const time=(value:string|null|undefined)=>value?Date.parse(value):null;
export function AccountCell({row}:{row:Pick<UserRow,'name'|'email'|'picture'|'createdAt'>}){
 const name=accountName(row);
 return <span className="flex min-w-0 items-center gap-2" title={`${row.email}\n加入 ${dateTime(row.createdAt)}`}><Avatar src={row.picture} label={name} size={24}/><span className="min-w-0"><span className={`${table.leadText} block font-medium sm:max-w-72`}>{row.name??'未設定名稱'}</span><span className="text-xs leading-4 text-zinc-600 max-sm:line-clamp-2 max-sm:min-h-8 max-sm:whitespace-normal max-sm:[overflow-wrap:anywhere] sm:block sm:max-w-72 sm:whitespace-normal sm:[overflow-wrap:anywhere] dark:text-zinc-400">{row.email}</span></span></span>;
}
/** The same identity on a phone card, where nothing is cut: this is what tells an administrator whose role changes. */
export function AccountCardHead({row}:{row:Pick<UserRow,'name'|'email'|'picture'>}){
 return <div className="flex min-w-0 items-start gap-3"><Avatar src={row.picture} label={accountName(row)} size={36}/><div className="min-w-0 [overflow-wrap:anywhere]"><p className="mb-0 text-base font-medium">{row.name??'未設定名稱'}</p><p className="mb-0 text-zinc-700 dark:text-zinc-300">{row.email}</p></div></div>;
}
export default function Users(){
 const session=useSession(),[users,setUsers]=useState<AccountUserInfo[]|null>(null),[activity,setActivity]=useState<Map<number,AccountActivity>|null>(null),[activityError,setActivityError]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[selected,setSelected]=useState<AccountUserInfo|null>(null),[query,setQuery]=useState(''),[done,setDone]=useState(''),[changeError,setChangeError]=useState(''),[retry,setRetry]=useState(0);
 useEffect(()=>{const controller=new AbortController(),signal=controller.signal;setError('');setActivityError('');
  void readerFetch<AccountUsers>('/auth/users',{signal}).then(data=>{if(!signal.aborted)setUsers(data.users);}).catch(e=>{if(!signal.aborted)setError(accountMessage(e));});
  // Counts are extra: the role list stays usable when they cannot be read.
  void readerFetch<AccountActivityList>('/auth/admin/user-activity',{signal}).then(data=>{if(!signal.aborted)setActivity(new Map(data.activity.map(a=>[a.userId,a])));}).catch(e=>{if(!signal.aborted){setActivity(new Map());setActivityError(accountMessage(e));}});
  return()=>controller.abort();},[retry]);
 const opener=useRef<HTMLElement|null>(null),doneBox=useRef<HTMLDivElement>(null),searchBox=useRef<HTMLInputElement>(null),confirmBox=useRef<HTMLDivElement>(null),selfId=session?.user?.id;
 // The result is read where it is announced; 回到這個帳號 then leads back to the row, which may be far below.
 useEffect(()=>{if(done)doneBox.current?.focus();},[done]);
 // The confirm button is disabled while sending, so a failed attempt would leave the keyboard nowhere.
 useEffect(()=>{if(changeError)confirmBox.current?.querySelector<HTMLElement>('[role="group"]')?.focus();},[changeError]);
 // An answer that was lost may still have changed the role: the list just read says so, and nothing is left to confirm.
 useEffect(()=>{if(!selected||busy)return;const now=users?.find(u=>u.id===selected.id),next=roleChange(selected);if(now&&now.role===next.role){setSelected(null);setChangeError('');setDone(`${accountName(now)}（${now.email}）目前已是${next.to}，不需要再變更。`);}},[users]);
 function ask(row:AccountUserInfo,event:MouseEvent<HTMLElement>){opener.current=event.currentTarget;setChangeError('');setDone('');setSelected(row);}
 async function change(){
  if(!selected||busy||roleLock(selected,selfId))return;
  const next=roleChange(selected);setBusy(true);setChangeError('');setDone('');
  try{await readerFetch('/auth/users/'+selected.id+'/role',{method:'PUT',body:{role:next.role}});setSelected(null);setDone(next.done);}
  catch(e){setChangeError(e instanceof AccountError&&e.code!=='ACCOUNT_UNAVAILABLE'?`身分沒有變更。${e.message}`:'沒有收到確定的結果，身分可能已經變更。正在重新讀取清單；若身分仍未改變，可以再按一次。');}
  finally{setBusy(false);setRetry(n=>n+1);}
 }
 const rows:UserRow[]=(users??[]).map(u=>({...u,activity:activity?.get(u.id)??(activity&&!activityError?{userId:u.id,follows:0,saves:0,apiKeys:0,feed:false,sessions:0,editorial:{event:0,nomination:0,decision:0},keywordReviews:0,roleChanges:0,lastActiveAt:null}:null)}));
 const shown=rows.filter(r=>accountMatches(r,query));
 const recent=rows.filter(r=>Date.now()-Date.parse(lastSeen(r))<=WEEK).length;
 const n=(value:number|null|undefined)=>value==null?'—':count(value);
 const changeButton=(r:UserRow,className='')=>roleLock(r,selfId)?null:<button type="button" className={button+' '+className+(selected?.id===r.id?' border-brand-600 bg-brand-50 font-semibold dark:bg-brand-950':'')} disabled={busy} aria-pressed={selected?.id===r.id} onClick={e=>ask(r,e)}>{selected?.id===r.id?'待上方確認':roleChange(r).label}<span className="sr-only">：{accountName(r)}{r.name?`（${r.email}）`:''}</span></button>;
 const columns:SortColumn<UserRow>[]=[
  // The email tells two accounts of the same name apart, so it stays beside the name on phones too. It takes up
  // two lines there whatever its length: collapsing the column while scrolling must not change the row height.
  {key:'name',label:'帳號',sort:r=>accountName(r),cell:r=><AccountCell row={r}/>},
  {key:'role',label:'身分',sort:r=>roleLabel(r),title:STAR_NOTE,cell:r=><span className="inline-flex items-center gap-2"><span className="text-xs">{roleLabel(r)}</span>{changeButton(r,'text-xs')??<span className={'text-xs '+muted} title={roleLock(r,selfId)?.reason}>{roleLock(r,selfId)?.short}</span>}</span>,card:r=>roleLabel(r)},
  // The default order is by this column, so it comes before the counts and shows without scrolling.
  {key:'seen',label:'最近活動',num:true,time:true,sort:r=>time(lastSeen(r)),cell:r=>dateTime(lastSeen(r))},
  {key:'interactions',label:'互動',num:true,title:'追蹤、收藏、有效的 API 金鑰與 RSS 訂閱的合計',sort:r=>interactions(r.activity),cell:r=><strong className="font-semibold">{n(interactions(r.activity))}</strong>},
  {key:'contributions',label:'貢獻',num:true,title:'事件編輯、頻道提名、頻道審核、關鍵字覆核與角色調整的合計',sort:r=>contributions(r.activity),cell:r=><strong className="font-semibold">{n(contributions(r.activity))}</strong>},
  {key:'login',label:'最近登入',num:true,time:true,sort:r=>time(r.lastLoginAt),cell:r=>dateTime(r.lastLoginAt)},
  {key:'sessions',label:'登入裝置',num:true,title:'目前仍有效的登入工作階段數',sort:r=>r.activity?.sessions??null,cell:r=>n(r.activity?.sessions)},
  {key:'follows',detail:true,label:'追蹤',num:true,sort:r=>r.activity?.follows??null,cell:r=>n(r.activity?.follows)},
  {key:'saves',detail:true,label:'收藏',num:true,sort:r=>r.activity?.saves??null,cell:r=>n(r.activity?.saves)},
  {key:'apiKeys',detail:true,label:'API 金鑰',num:true,sort:r=>r.activity?.apiKeys??null,cell:r=>n(r.activity?.apiKeys)},
  {key:'feed',detail:true,label:'RSS',num:true,sort:r=>r.activity?(r.activity.feed?1:0):null,first:'desc',cell:r=>r.activity?(r.activity.feed?'有':'—'):'—'},
  {key:'events',detail:true,label:'事件編輯',num:true,sort:r=>r.activity?.editorial.event??null,cell:r=>n(r.activity?.editorial.event)},
  {key:'nominations',detail:true,label:'頻道提名',num:true,sort:r=>r.activity?.editorial.nomination??null,cell:r=>n(r.activity?.editorial.nomination)},
  {key:'decisions',detail:true,label:'頻道審核',num:true,sort:r=>r.activity?.editorial.decision??null,cell:r=>n(r.activity?.editorial.decision)},
  {key:'keywords',detail:true,label:'關鍵字覆核',num:true,sort:r=>r.activity?.keywordReviews??null,cell:r=>n(r.activity?.keywordReviews)},
  {key:'roles',detail:true,label:'角色調整',num:true,sort:r=>r.activity?.roleChanges??null,cell:r=>n(r.activity?.roleChanges)},
 ];
 const reload=()=>setRetry(n=>n+1);
 return <div className="grid min-w-0 gap-4">
  {error&&<ErrorNotice className="" message={users?`無法更新，以下是先前載入的帳號。${error}`:error} onRetry={reload} retryLabel="重新讀取" busy={busy}/>}
  {activityError&&!error&&<ErrorNotice className="" message={`活動統計暫時讀不到，先只列帳號與身分。${activityError}`} onRetry={reload} retryLabel="重新讀取" busy={busy}/>}
  {!users&&!error&&<LoadingNotice/>}
  <div ref={doneBox} tabIndex={-1} className={done?'flex scroll-my-24 flex-wrap items-center gap-x-3 text-sm text-emerald-800 dark:text-emerald-200':'sr-only'}><p role="status" className="mb-0 min-w-0 [overflow-wrap:anywhere]">{done}</p>{done&&<button type="button" className={textButton} onClick={()=>{const back=opener.current;if(back?.isConnected&&back.offsetParent)back.focus();else searchBox.current?.focus();}}>回到這個帳號</button>}</div>
  {selected&&<div ref={confirmBox}><ConfirmPanel key={selected.id} title={roleChange(selected).title} confirmLabel={'確認'+roleChange(selected).label} busy={busy} error={changeError} onConfirm={()=>void change()} onCancel={()=>{setSelected(null);setChangeError('');}}><p className="mb-1 [overflow-wrap:anywhere]">身分：{roleChange(selected).from} → <strong className="font-medium text-zinc-900 dark:text-zinc-100">{roleChange(selected).to}</strong>。請先核對電子郵件 <strong className="font-medium text-zinc-900 dark:text-zinc-100">{selected.email}</strong>。</p><p className="mb-0">{roleChange(selected).effect}</p></ConfirmPanel></div>}
  {users&&<input ref={searchBox} type="search" className={field+' w-full sm:w-72'} aria-label="搜尋帳號" placeholder="搜尋名稱或電子郵件" value={query} onChange={e=>setQuery(e.target.value)}/>}
  {rows.some(r=>r.adminSource==='config'&&!r.disabled)&&<p className={'mb-0 text-sm '+muted}>{STAR_NOTE}</p>}
  {users&&<SortTable rows={shown} columns={columns} rowKey={r=>r.id} label="帳號活動表" initial={{key:'seen',dir:'desc'}} empty={users.length?'沒有符合搜尋的帳號。':'還沒有任何帳號登入過。'} onClear={query?()=>setQuery(''):undefined} cards={{head:r=><AccountCardHead row={r}/>,name:accountName,main:['role','seen'],actions:r=>changeButton(r,'w-full')??<p className={'mb-0 '+muted}>{roleLock(r,selfId)?.reason}</p>}} summary={`共 ${count(users.length)} 個帳號，${query.trim()?`符合搜尋 ${count(shown.length)} 個`:`近 7 天有活動 ${count(recent)} 個`}`}/>}
 </div>;
}
