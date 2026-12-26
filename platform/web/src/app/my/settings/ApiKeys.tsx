'use client';
import {useEffect,useState} from 'react';
import type {PersonalApiKey} from '../../../../../shared/api-key-contracts';
import {PERSONAL_API_KEY_HEADER,PERSONAL_API_KEY_LABEL_MAX,PERSONAL_API_KEYS_MAX} from '../../../../../shared/api-key-contracts';
import {readerFetch} from '@/lib/reader';
import {dateTime} from '@/lib/format';
import {useSession} from '@/lib/session';
import {AccountError,accountMessage,outcomeUnknown} from '@/lib/account-client';
import {activeKeys,canCreateKey,cleanLabel,keyPath,parseApiKeys,parseIssuedKey} from '@/lib/api-keys-client';
import ConfirmPanel from '@/components/reader/ConfirmPanel';
import OneTimeSecret from '@/components/reader/OneTimeSecret';
import {ErrorNotice,LoadingNotice} from '@/components/reader/StateNotice';
import {button,field,muted,primary} from '@/components/reader/styles';
/** The plaintext token lives only in this component's state, shown once: never stored, logged or put in a URL.
 * It is cleared on close, unmount (state is discarded) and whenever the signed-in user changes.
 * Reloading the list clears it too, so neither a reload nor a second key is offered while it is on screen. */
/** Names and prefixes can repeat; the record id cannot, and unlike the token it opens nothing. */
export const keyName=(k:Pick<PersonalApiKey,'id'|'label'>)=>`「${k.label}」（編號 ${k.id}）`;
export default function ApiKeys(){const userId=useSession()?.user?.id??null;const [keys,setKeys]=useState<PersonalApiKey[]|null>(null),[disabled,setDisabled]=useState(false),[token,setToken]=useState(''),[label,setLabel]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[retry,setRetry]=useState(0),[revoking,setRevoking]=useState<string|null>(null);
 useEffect(()=>{setToken('');setRevoking(null);setKeys(null);if(userId===null)return;const controller=new AbortController();setError('');void readerFetch<unknown>(keyPath(),{signal:controller.signal}).then(data=>{if(!controller.signal.aborted){setKeys(parseApiKeys(data));setDisabled(false);}}).catch(e=>{if(controller.signal.aborted)return;if(e instanceof AccountError&&e.code==='API_KEYS_DISABLED')setDisabled(true);else setError(accountMessage(e));});return()=>controller.abort();},[userId,retry]);
 const fail=(e:unknown)=>{if(e instanceof AccountError&&e.code==='API_KEYS_DISABLED'){setDisabled(true);setToken('');}else if(outcomeUnknown(e)){
    setKeys(null);
    setRevoking(null);
    setError('沒有收到完整回應，請重新讀取清單，確認金鑰狀態。若有新建但未取得的金鑰，請先撤銷再建立。');
 }else setError(accountMessage(e));};
 async function create(){if(token||busy)return;const clean=cleanLabel(label);if(!clean){setError(accountMessage(new AccountError('INVALID_LABEL')));return;}if(keys&&!canCreateKey(keys)){setError(accountMessage(new AccountError('API_KEY_LIMIT')));return;}setRevoking(null);setBusy(true);setError('');try{const issued=parseIssuedKey(await readerFetch<unknown>(keyPath(),{method:'POST',body:{label:clean}}));setKeys(list=>[issued.key,...(list??[]).filter(k=>k.id!==issued.key.id)]);setToken(issued.token);setLabel('');}catch(e){fail(e);}finally{setBusy(false);}}
 async function revoke(id:string){setBusy(true);setError('');try{const data=await readerFetch<{revoked?:unknown}>(keyPath(id),{method:'DELETE'});if(data.revoked!==true)throw new AccountError('ACCOUNT_UNAVAILABLE');const now=new Date().toISOString();setKeys(list=>(list??[]).map(k=>k.id===id?{...k,revokedAt:k.revokedAt??now}:k));setRevoking(null);}catch(e){fail(e);}finally{setBusy(false);}}
 const close=()=>{setToken('');};
 const heading=<h2 id="api-keys" className="text-lg font-semibold">個人 API 金鑰</h2>;
 if(disabled)return <section aria-labelledby="api-keys">{heading}<p role="status" className={'mt-2 text-sm '+muted}>個人 API 金鑰目前未開放。公開 API 仍可不帶金鑰使用，詳見 <a className="underline underline-offset-4" href="/api">API 文件</a>。</p></section>;
 const active=keys?activeKeys(keys):[],revoked=keys?keys.filter(k=>k.revokedAt!==null):[],full=keys!==null&&!canCreateKey(keys);
 return <section aria-labelledby="api-keys">{heading}
  <p className={'mt-2 text-sm '+muted}>金鑰只提高 <a className="underline underline-offset-4" href="/api">公開 API</a> 的讀取額度，不是登入或管理權限。以 <code>{PERSONAL_API_KEY_HEADER}</code> 標頭傳送，勿放在網址、日誌或公開程式碼中。每人最多 {PERSONAL_API_KEYS_MAX} 把有效金鑰。</p>
  {error&&!revoking&&<ErrorNotice message={error} onRetry={token?undefined:()=>{setError('');setRetry(n=>n+1);}} retryLabel="重新讀取清單" busy={busy}/>}
  {!keys&&!error&&<LoadingNotice/>}
  {token&&<OneTimeSecret value={token} label="新的 API 金鑰" title="金鑰只顯示這一次，關閉後無法再次取得，請現在複製保存。" closeLabel="我已保存，關閉" onClose={close}/>}
  {keys&&<div className="mt-4 space-y-4">
   <form className="flex flex-wrap items-end gap-2" onSubmit={e=>{e.preventDefault();void create();}}><label className="grid w-full gap-1 text-sm sm:w-72">金鑰名稱<input value={label} maxLength={PERSONAL_API_KEY_LABEL_MAX} autoComplete="off" onChange={e=>setLabel(e.target.value)} disabled={busy||full||!!token} aria-describedby="api-key-hint" placeholder="例如：研究用腳本" className={field+' w-full'}/></label><button type="submit" className={primary} disabled={busy||full||!!token||!label.trim()}>{busy&&!revoking?'處理中…':'建立金鑰'}</button></form>
   <p id="api-key-hint" className={'text-sm '+muted}>{token?'請先保存並關閉上方的新金鑰，再建立下一把。':full?`有效金鑰已達 ${PERSONAL_API_KEYS_MAX} 把上限，請先撤銷不用的金鑰。`:'名稱只用來辨識用途，最多 64 字。名稱可以重複，請以編號區分。'}<span className="ml-2 inline-block tabular-nums">有效 {active.length} / {PERSONAL_API_KEYS_MAX} 把</span></p>
   {active.length===0?<p className={'text-sm '+muted}>{revoked.length?'目前沒有有效的金鑰。':'尚未建立金鑰。'}</p>:<ul aria-label="有效的 API 金鑰" className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 text-sm dark:divide-zinc-800 dark:border-zinc-800">{active.map(k=><li key={k.id} className="p-3"><KeyLine k={k}/>
    <button type="button" className={button+' mt-2'} disabled={busy||!!token} aria-expanded={revoking===k.id} onClick={()=>{setError('');setRevoking(k.id);}}>撤銷<span className="sr-only">{keyName(k)}</span></button>
    {revoking===k.id&&<ConfirmPanel className="mt-3" title={`撤銷${keyName(k)}？`} confirmLabel="確認撤銷" busy={busy} error={error} onConfirm={()=>void revoke(k.id)} onCancel={()=>{setRevoking(null);setError('');}}>只會撤銷編號 {k.id} 這一把（前綴 {k.prefix}…，{dateTime(k.createdAt)} 建立），其他金鑰不受影響。使用這把金鑰的程式會改用匿名額度。撤銷無法復原。</ConfirmPanel>}
   </li>)}</ul>}
   {revoked.length>0&&<details className="text-sm"><summary className={'min-h-8 cursor-pointer '+muted}>已撤銷的金鑰（{revoked.length}）</summary><ul className="mt-2 divide-y divide-zinc-200 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">{revoked.map(k=><li key={k.id} className="p-3"><KeyLine k={k}/></li>)}</ul></details>}
  </div>}</section>;
}
export function KeyLine({k}:{k:PersonalApiKey}){return <><div className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="min-w-0 break-words font-medium">{k.label}</span><span className="text-xs tabular-nums [overflow-wrap:anywhere]">編號 {k.id}</span><code className={'break-all text-xs '+muted}>{k.prefix}…</code>{k.revokedAt&&<span className="rounded bg-zinc-100 px-1.5 text-xs dark:bg-zinc-800">已撤銷</span>}</div><p className={'mb-0 mt-1 text-xs '+muted}>建立於 <time dateTime={k.createdAt}>{dateTime(k.createdAt)}</time>；{k.lastUsedAt?<>最近使用 <time dateTime={k.lastUsedAt}>{dateTime(k.lastUsedAt)}</time></>:'尚未使用'}{k.revokedAt&&<>；撤銷於 <time dateTime={k.revokedAt}>{dateTime(k.revokedAt)}</time></>}</p></>;}
