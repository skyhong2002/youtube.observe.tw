'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import type {AccountSession} from '../../../../../shared/account-contracts';
import {decideRankingDisplay,fetchRankingDisplay,keywordReviewMessage,type RankingDisplayEntry} from '@/lib/keyword-review-client';
import {dateTime} from '@/lib/format';
import ConfirmPanel from '@/components/reader/ConfirmPanel';
import {ErrorNotice,LoadingNotice} from '@/components/reader/StateNotice';
import {styles} from './review-details';

type State={kind:'loading'}|{kind:'error';message:string}|{kind:'ready';rows:RankingDisplayEntry[]};
/** Labels an administrator excluded from the 熱門標籤排行 (latest approved decision per label).
 * Restoring records a new approved "keep" decision; the history stays in the review log. */
export function RankingExclusionsView({rows,busy,onRestore,canExclude=!!onRestore}:{rows:RankingDisplayEntry[];busy:string|null;onRestore?:(row:RankingDisplayEntry)=>void;canExclude?:boolean}){
 if(!rows.length)return <p className={styles.note}>目前沒有管理員排除的關鍵字。{canExclude&&'可在熱門標籤排行或關鍵字頁按「排除」。'}</p>;
 return <ul className="divide-y divide-zinc-100 rounded-xl border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">{rows.map(row=>
  <li key={row.termKey} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-3 text-sm">
   <div className="min-w-0 flex-1 basis-48 [overflow-wrap:anywhere]"><p className="mb-0 font-medium">{row.term}</p><p className="mb-0 text-zinc-600 dark:text-zinc-400">理由：{row.reason}</p><p className="mb-0 text-xs text-zinc-600 dark:text-zinc-400">{dateTime(row.decidedAt)} · {row.decidedBy}</p></div>
   {onRestore&&<button type="button" className={styles.button} disabled={busy!==null} onClick={()=>onRestore(row)}>{busy===row.termKey?'恢復中…':'恢復顯示'}<span className="sr-only">「{row.term}」</span></button>}
  </li>)}</ul>;
}
/** What restoring does to the ranking here: true or false as the review status says, undefined while that is unknown. */
export const restoreEffect=(applied:boolean|undefined)=>applied===undefined?'目前無法確認熱門標籤排行會不會因此改變。':applied?'約 1–2 分鐘後，這個詞可以重新列入熱門標籤排行。':'覆核結果目前沒有套用到熱門標籤排行，排行不會因此改變。';
export const restoredMessage=(term:string,applied:boolean|undefined)=>`已恢復「${term}」並留下紀錄。${restoreEffect(applied)}`;
/** What this section can do now. It promises nothing the review status has not confirmed. */
export function exclusionsNote({checking,writeEnabled,rankingApplied}:{checking:boolean;writeEnabled?:boolean;rankingApplied?:boolean}){
 if(writeEnabled===undefined)return checking?'正在確認現在能否恢復顯示…':'無法讀取目前狀態，所以還不能確認你現在能否恢復顯示，也不能確認恢復後熱門標籤排行會不會改變。請先重新讀取狀態。';
 if(!writeEnabled)return '現在只能查看這份清單，不能恢復顯示。';
 return (rankingApplied?'按「恢復顯示」並確認後，關鍵字可以重新列入熱門標籤排行。只影響排行顯示，':'可以按「恢復顯示」留下決定，但覆核結果目前沒有套用到熱門標籤排行，排行不會改變。')+'原始詞彙與比對證據保留；每次排除與恢復都會留下紀錄。';
}
/** `writeEnabled` and `rankingApplied` are undefined until the review status is read; the server still authorizes every restore. */
export default function RankingExclusions({session,checking=false,writeEnabled,rankingApplied}:{session:AccountSession;checking?:boolean;writeEnabled?:boolean;rankingApplied?:boolean}){
 const[state,setState]=useState<State>({kind:'loading'}),[busy,setBusy]=useState<string|null>(null),[message,setMessage]=useState<string|null>(null),[asking,setAsking]=useState<RankingDisplayEntry|null>(null),[failed,setFailed]=useState('');
 const doneBox=useRef<HTMLParagraphElement>(null),confirmBox=useRef<HTMLDivElement>(null);
 const load=useCallback(async()=>{setState(s=>s.kind==='ready'?s:{kind:'loading'});try{setState({kind:'ready',rows:await fetchRankingDisplay()});}catch(e){setState({kind:'error',message:keywordReviewMessage(e)});}},[]);
 useEffect(()=>{void load();},[load]);
 // The restored row leaves the list with its button, so the keyboard goes to the result; after a failure, back to the question.
 useEffect(()=>{if(message)doneBox.current?.focus();},[message]);
 useEffect(()=>{if(failed)confirmBox.current?.querySelector<HTMLElement>('[role="group"]')?.focus();},[failed]);
 const restore=async(row:RankingDisplayEntry)=>{
  if(busy||writeEnabled===false)return;
  setBusy(row.termKey);setMessage(null);setFailed('');
  try{await decideRankingDisplay([row.term],'keep',session);setAsking(null);setMessage(restoredMessage(row.term,rankingApplied));void load();}
  catch(e){setFailed(`「${row.term}」沒有確認恢復：${keywordReviewMessage(e)}`);}
  finally{setBusy(null);}
 };
 return <section className="grid min-w-0 gap-2" aria-labelledby="ranking-exclusions">
  <h2 id="ranking-exclusions" className="text-lg font-semibold">管理員排除的關鍵字</h2>
  <p className={styles.note}>{exclusionsNote({checking,writeEnabled,rankingApplied})}</p>
  <p ref={doneBox} tabIndex={-1} role="status" className={message?'mb-0 scroll-my-24 text-sm text-emerald-800 dark:text-emerald-200':'sr-only'}>{message}</p>
  {asking&&<div ref={confirmBox}><ConfirmPanel key={asking.termKey} title={`恢復「${asking.term}」在熱門標籤排行的顯示？`} confirmLabel="確認恢復顯示" busy={busy!==null} error={failed} onConfirm={()=>void restore(asking)} onCancel={()=>{setAsking(null);setFailed('');}}>{writeEnabled===undefined&&'目前無法確認能否恢復，伺服器會再檢查一次。'}{restoreEffect(rankingApplied)}<br/>當時排除的理由：{asking.reason}</ConfirmPanel></div>}
  {state.kind==='loading'?<LoadingNotice/>:state.kind==='error'?<ErrorNotice className="" message={`無法讀取排除清單。${state.message}`} onRetry={()=>void load()} retryLabel="重新讀取排除清單"/>:<RankingExclusionsView rows={state.rows} busy={busy} canExclude={writeEnabled===true} onRestore={writeEnabled!==false?row=>{setMessage(null);setFailed('');setAsking(row);}:undefined}/>}
 </section>;
}
