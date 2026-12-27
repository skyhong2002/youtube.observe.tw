'use client';
import {useRef,useState} from 'react';
import {useSession} from '@/lib/session';
import {decideRankingDisplay,fetchReviewStatus,keywordReviewMessage} from '@/lib/keyword-review-client';
import {pill,pillOff} from '@/lib/pill-styles';

/** Administrator-only island on public keyword surfaces. Anonymous HTML stays shareable:
 * nothing renders until the client session reports role 'admin'. One confirmed click
 * submits and approves a ranking-display exclusion for every exact label of the row;
 * vocabulary and matching evidence are kept, and /admin/keywords can restore it. */
export default function KeywordExcludeButton({terms,label,compact=false}:{terms:string[];label:string;compact?:boolean}){
 const session=useSession(),ref=useRef<HTMLSpanElement>(null),[state,setState]=useState<'idle'|'busy'|'done'>('idle'),[error,setError]=useState('');
 const [applied,setApplied]=useState(false);
 if(session?.user?.role!=='admin'||!terms.length)return null;
 if(state==='done')return <span ref={ref} role="status" className="text-xs text-amber-700 dark:text-amber-400">{applied?'已記錄排除，排行約 1–2 分鐘後更新':'已記錄排除，目前未套用到排行'}</span>;
 const exclude=async()=>{
  if(state!=='idle')return;
  setState('busy');setError('');
  try{
   // Read only on intent, not once per row in a ranking.
   const gate=await fetchReviewStatus();
   if(!gate.writeEnabled||gate.status!=='ready'){
    setState('idle');setError('目前無法送出排除決定。請至關鍵字覆核查看狀態。');return;
   }
   if(!window.confirm(`${gate.rankingOverlayEnabled?'從熱門標籤排行排除':'目前不套用到排行。仍要記錄排除'}「${label}」？\n${terms.length>1?`包含 ${terms.length} 種寫法：${terms.join('、')}\n`:''}詞彙與比對紀錄會保留，可在「管理 › 關鍵字覆核」恢復。`)){setState('idle');return;}
   await decideRankingDisplay(terms,'exclude',session);setApplied(gate.rankingOverlayEnabled);setState('done');
  }
  catch(e){setState('idle');setError(keywordReviewMessage(e));}
 };
 return <span ref={ref} className="inline-flex max-w-full flex-wrap items-center gap-2">
  <button type="button" onClick={exclude} disabled={state==='busy'} aria-busy={state==='busy'||undefined} title="從熱門標籤排行排除（管理員）" aria-label={`從熱門標籤排行排除「${label}」`}
   className={compact?'min-h-6 rounded-full border border-zinc-300 px-2 py-0.5 text-xs text-zinc-600 hover:border-red-500 hover:text-red-600 disabled:opacity-60 dark:border-zinc-700 dark:text-zinc-400':`${pill} ${pillOff} hover:border-red-500 hover:text-red-600`}>
   {state==='busy'?'處理中…':compact?'排行排除':'從熱門標籤排行排除…'}
  </button>
  {error&&<span role="alert" className="whitespace-normal text-xs text-red-700 dark:text-red-300">{error}</span>}
 </span>;
}
