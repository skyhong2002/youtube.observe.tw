import Link from 'next/link';
import type {ReactNode} from 'react';
import {dateTime} from '@/lib/format';
import {ErrorNotice} from '@/components/reader/StateNotice';
import {button,field,primary} from '@/components/reader/styles';
import {NOT_APPLIED_NOTICE,VOCABULARY_LIMIT,VOCABULARY_SOURCE,actionLabels,contextLabels,decisionLabels,statusLabels,type KeywordReview,type ReviewDetail,type ReviewExecution,type ReviewPreview,type ReviewStatusInfo,type VocabularyChoice,type VocabularyLookup} from '@/lib/keyword-review-client';
/**
 * Pure presentational pieces for /admin/keywords (no hooks, no fetch), so they render in SSR tests.
 * All values are rendered as React text; no raw HTML and no arbitrary payload/JSON dumps.
 */
export const styles={
 note:'text-sm text-zinc-600 dark:text-zinc-400',
 card:'rounded-lg border border-zinc-200 bg-white p-4 text-sm dark:border-zinc-800 dark:bg-zinc-900',
 button,
 primary,
 field:'w-full '+field,
 alert:'rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100',
};
/** What approved decisions do in general. It is not a reading of this environment; GateSummary is. */
export function NotAppliedBadge(){
 return <p role="note" className="w-fit max-w-full rounded-lg border border-amber-400 bg-amber-50 px-3 py-1.5 text-sm font-semibold text-amber-900 dark:border-amber-600 dark:bg-amber-950 dark:text-amber-100"><span className="font-normal">一般規則：</span>{NOT_APPLIED_NOTICE}<span className="font-normal">（原始詞彙與命中證據保留）。是否正在執行，以「目前狀態」為準。</span></p>;
}
export type GateState={kind:'loading'}|{kind:'session-error';message:string}|{kind:'login-disabled'}|{kind:'signed-out';loginUrl:string}|{kind:'forbidden'}|{kind:'feature-disabled'}|{kind:'schema-unavailable'}|{kind:'status-error';message:string};
/** Access and feature-gate notices. `action` is an optional retry/login control supplied by the caller. */
export function GateNotice({state,action}:{state:GateState;action?:ReactNode}){
 switch(state.kind){
  case 'loading':return <p role="status" className={styles.note}>載入登入狀態…</p>;
  case 'session-error':return <ErrorNotice className="" message={state.message}>{action}</ErrorNotice>;
  case 'login-disabled':return <p className={styles.note}>Google 登入尚未開放；關鍵字覆核只接受 Google 管理員登入，不接受服務權杖。</p>;
  case 'signed-out':return <div className={styles.card}><p className="mb-0">請先使用 Google 管理員帳號登入，再檢視覆核紀錄。登入後會回到這一頁。</p><a className={styles.primary+' mt-3'} href={state.loginUrl}>使用 Google 登入</a></div>;
  case 'forbidden':return <div className={styles.card}><p role="alert" className="mb-0">此帳號沒有管理員權限，無法檢視或提出關鍵字覆核。需要權限時，請現有的管理員在「帳號」頁調整。</p><Link className={styles.button+' mt-3'} href="/my">前往我的動態</Link></div>;
  case 'feature-disabled':return <p role="status" className={styles.alert}>關鍵字覆核功能尚未啟用（預設關閉）。啟用前不會讀寫任何覆核紀錄。</p>;
  case 'schema-unavailable':return <p role="status" className={styles.alert}>覆核紀錄資料表尚未就緒，暫時無法讀寫。此狀態不會自動修復或建立資料表。</p>;
  case 'status-error':return <ErrorNotice className="" message={state.message}>{action}</ErrorNotice>;
 }
}
/** The general rule, one step below what can be done here. Open only where a decision can actually be sent. */
export function RuleNote({open=false}:{open?:boolean}){
 return <details open={open} className="min-w-0 text-sm"><summary className="min-h-8 w-fit cursor-pointer content-center text-zinc-600 dark:text-zinc-400">一般規則：核准後會影響什麼</summary><div className="mt-2"><NotAppliedBadge/></div></details>;
}
/** What an administrator can do here right now, in the words of the buttons below, and whether it reaches the ranking. */
export function GateSummary({info}:{info:ReviewStatusInfo}){
 const ready=info.status==='ready',write=ready&&info.writeEnabled;
 const rows:[boolean,string,string][]=[
  [ready,'查看',ready?'被排除的關鍵字、覆核紀錄與明細。':'覆核紀錄尚未就緒，暫時無法讀取。'],
  [ready,'預覽',ready?'搜尋詞彙、填寫提案，先看結果；預覽不會寫入。':'覆核紀錄就緒後才能預覽。'],
  [write,'送出',write?'提出保留或排除、核准或駁回提案、恢復顯示。':'現在不能新增決定，也不能恢復顯示。要開放需由系統維護者調整伺服器設定。'],
 ];
 return <section className={styles.card+' grid gap-3'} aria-labelledby="review-status"><h2 id="review-status" className="text-lg font-semibold">目前狀態</h2>
  <p className="mb-0 text-base font-medium">{write?'可以查看、預覽，也可以送出決定。':ready?'只能查看與預覽，不能送出決定。':'覆核紀錄暫時無法使用。'}</p>
  <ul className="grid gap-2">{rows.map(([on,label,effect])=><li key={label} className="flex min-w-0 items-baseline gap-2"><span className={'shrink-0 rounded-full px-2 py-0.5 text-xs '+(on?'bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200':'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300')}>{on?'可以':'不可以'}</span><span className="min-w-0"><strong className="font-medium">{label}</strong>：{effect}</span></li>)}</ul>
  <p className={'mb-0 '+styles.note}>{info.rankingOverlayEnabled?'對排行的影響：已核准的「排行顯示」決定正在影響熱門標籤排行；「文字比對」只記錄。':'對排行的影響：已核准的決定目前只留下紀錄，不會改變熱門標籤排行。'}</p>
 </section>;
}
/** What approving one proposal does here; `applied` is whether ranking decisions reach the ranking. */
export function approvalEffect(context:KeywordReview['context'],applied:boolean){
 return context==='youtube-text-matching'?'核准後只留下紀錄，不影響文字比對。':applied?'核准後會套用到熱門標籤排行。':'核准後目前只留下紀錄，熱門標籤排行不會改變。';
}
function Field({label,children}:{label:string;children:ReactNode}){
 return <div className="grid gap-x-2 sm:grid-cols-[8rem_minmax(0,1fr)]"><dt className="text-zinc-500 dark:text-zinc-400">{label}</dt><dd className="mb-1 min-w-0 [overflow-wrap:anywhere] sm:mb-0">{children}</dd></div>;
}
/** What was proposed, by whom and why; the exact snapshot identity and provenance open below it. */
export function ReviewFields({review}:{review:KeywordReview}){
 const e=review.evidence;
 return <div className="grid min-w-0 gap-2"><dl className="grid gap-1">
  <Field label="原始詞彙"><strong data-testid="raw-term">{e.rawTerm}</strong></Field>
  <Field label="提案">{decisionLabels[review.decision]}</Field>
  <Field label="情境">{contextLabels[review.context]}</Field>
  <Field label="狀態">{statusLabels[review.status]} · 修訂 {review.revision}</Field>
  <Field label="提案理由"><span className="whitespace-pre-wrap">{review.reason}</span></Field>
  <Field label="提案者">{review.submittedBy}</Field>
  <Field label="建立／更新"><time dateTime={review.createdAt}>{dateTime(review.createdAt)}</time> ／ <time dateTime={review.updatedAt}>{dateTime(review.updatedAt)}</time></Field>
 </dl>
 <details><summary className="min-h-8 w-fit cursor-pointer content-center text-zinc-600 dark:text-zinc-400">詞彙版本、比對規則與來源證據</summary><dl className="mt-1 grid gap-1">
  <Field label="詞彙版本">{e.vocabularyVersion}</Field>
  <Field label="詞彙鍵"><code>{e.termKey}</code></Field>
  <Field label="比對規則">{e.ruleVersion}</Field>
  <Field label="情境代碼"><code>{review.context}</code></Field>
  <Field label="套用規則">{NOT_APPLIED_NOTICE}</Field>
  <Field label="來源">{e.source}</Field>
  <Field label="上游編號">{e.provenance.upstreamId??'（未提供）'}</Field>
  <Field label="媒體">{e.provenance.media.length?e.provenance.media.join('、'):'（未提供）'}</Field>
  <Field label="證據雜湊"><code>{e.sha256}</code></Field>
 </dl></details></div>;
}
export function ReviewDetailView({detail}:{detail:ReviewDetail}){
 return <div className="grid gap-3">
  <ReviewFields review={detail.review}/>
  <p className={styles.note}>原始詞彙池與命中證據不會被改寫；此快照只保存覆核當下的詞彙資料，並非所有上游文章稽核。</p>
  <h3 className="font-semibold">稽核紀錄（最多 100 筆）</h3>
  {detail.audit.length===0?<p className={styles.note}>沒有稽核紀錄。</p>:<ol className="grid gap-2">{detail.audit.map(a=><li key={a.sequence} className="rounded border border-zinc-200 p-2 dark:border-zinc-800">
   <p>#{a.sequence} · {actionLabels[a.action]} · {a.actor} · <time dateTime={a.createdAt}>{dateTime(a.createdAt)}</time></p>
   <p>狀態：{a.fromStatus?statusLabels[a.fromStatus]:'（新建）'} → {a.toStatus?statusLabels[a.toStatus]:'（無法辨識）'}</p>
   <p className="mb-0 whitespace-pre-wrap [overflow-wrap:anywhere]">理由：{a.reason}</p>
  </li>)}</ol>}
 </div>;
}
export function ReviewTable({rows,selectedId,onSelect,disabled,version,onClear}:{rows:KeywordReview[];selectedId:string|null;onSelect?:(id:string)=>void;disabled?:boolean;version?:string;onClear?:()=>void}){
 if(!rows.length)return <div className="flex flex-wrap items-center gap-3"><p className={'mb-0 '+styles.note}>{version?`詞彙版本「${version}」沒有覆核紀錄。`:'沒有覆核紀錄。'}</p>{version&&onClear&&<button type="button" className={styles.button} onClick={onClear}>清除篩選</button>}</div>;
 return <ul className="grid gap-2">{rows.map(r=><li key={r.id}><button type="button" disabled={disabled} aria-pressed={r.id===selectedId} onClick={()=>onSelect?.(r.id)} className={'w-full rounded-lg border px-3 py-2 text-left text-sm [overflow-wrap:anywhere] disabled:cursor-not-allowed disabled:opacity-100 disabled:text-zinc-600 dark:disabled:text-zinc-400 '+(r.id===selectedId?'border-brand-600 bg-brand-50 dark:bg-zinc-800':'border-zinc-200 dark:border-zinc-800')}>
  <span className="flex items-start justify-between gap-3"><strong className="min-w-0">{r.evidence.rawTerm}</strong><span className={'shrink-0 rounded-full px-2 py-0.5 text-xs '+(r.status==='pending'?'bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-200':'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300')}>{statusLabels[r.status]}</span></span>
  <span className="block">{decisionLabels[r.decision]} · {contextLabels[r.context]} · 更新 {dateTime(r.updatedAt)}</span>
  <span className="block text-xs text-zinc-600 dark:text-zinc-400">修訂 {r.revision} · {r.evidence.vocabularyVersion} · {r.evidence.ruleVersion}</span>
 </button></li>)}</ul>;
}
export function PreviewView({preview,writeEnabled}:{preview:ReviewPreview;writeEnabled:boolean}){
 const c=preview.command,a=preview.after;
 return <section aria-label="預覽" className={styles.card+' grid gap-2'}>
  <h3 className="font-semibold">預覽：{c.action==='submit'?'提出'+decisionLabels[c.decision]:actionLabels[c.action]+'此提案'}（尚未寫入）</h3>
  <NotAppliedBadge/>
  <p className={styles.note}>伺服器解析結果如下。是否會影響排行，請看上方「目前狀態」。原始詞彙池與命中證據保留。</p>
  <ReviewFields review={a}/>
  {preview.before&&<p>狀態變更：{statusLabels[preview.before.status]}（修訂 {preview.before.revision}）→ {statusLabels[a.status]}（修訂 {a.revision}）</p>}
  {preview.warnings.map((w,i)=><p role="note" key={i}><strong>{w}</strong></p>)}
  <p className={styles.note}>預覽雜湊：<code>{preview.previewHash.slice(0,16)}…</code> · 請求編號：<code className="break-all">{c.requestId}</code></p>
  {!writeEnabled&&<p role="status" className={styles.alert}>現在只能預覽，不能送出；上面的內容沒有寫入。</p>}
 </section>;
}
export type VocabularySearchState=
 |{kind:'idle'}
 |{kind:'loading';query:string}
 |{kind:'error';query:string;message:string}
 |{kind:'ready';query:string;lookup:VocabularyLookup};
const sourceLink=<a className="text-brand-700 underline dark:text-brand-300" href={VOCABULARY_SOURCE} rel="noopener noreferrer" target="_blank">新文易數 tag.observe.tw</a>;
/** Search result chooser for the public vocabulary snapshot. Rows render as text; selection is by exact key. */
export function VocabularyResults({state,selectedKey,onSelect,onRetry,disabled}:{state:VocabularySearchState;selectedKey:string|null;onSelect?:(choice:VocabularyChoice)=>void;onRetry?:()=>void;disabled?:boolean}){
 switch(state.kind){
  case 'idle':return <p className={styles.note}>輸入詞彙後搜尋目前已發布的公開詞彙快照，再從結果中選擇。</p>;
  case 'loading':return <p role="status" className={styles.note}>正在搜尋「{state.query}」…</p>;
  case 'error':return <p role="alert" className={styles.note}>{state.message}{onRetry&&<button type="button" className="ml-2 underline" onClick={onRetry}>重試搜尋</button>}</p>;
 }
 const l=state.lookup;
 if(l.status==='not-synchronized')return <p role="status" className={styles.alert}>公開詞彙池尚未同步（目前沒有已發布版本），無法從搜尋選擇詞彙。{onRetry&&<button type="button" className="ml-2 underline" onClick={onRetry}>重試搜尋</button>}</p>;
 return <div className="grid gap-2">
  <p className={styles.note}>來源：{sourceLink} · 詞彙版本 <code>{l.version}</code> · 「{state.query}」共 {l.total} 筆{l.total>l.rows.length?`，僅列出前 ${VOCABULARY_LIMIT} 筆，請輸入更精確的詞`:''}{l.upstreamSnapshotConsistent?'':' · 上游快照一致性未確認'}</p>
  {l.rows.length===0?<p className={styles.note}>找不到符合「{state.query}」的詞彙。可改用其他寫法，或到原始詞彙池瀏覽。</p>:
  <ul className="grid gap-1" aria-label="詞彙搜尋結果">{l.rows.map(r=><li key={r.key}><button type="button" disabled={disabled} aria-pressed={r.key===selectedKey} onClick={()=>onSelect?.(r)} className={'w-full rounded-lg border px-3 py-2 text-left text-sm [overflow-wrap:anywhere] disabled:cursor-not-allowed disabled:opacity-100 disabled:text-zinc-600 dark:disabled:text-zinc-400 '+(r.key===selectedKey?'border-brand-600 bg-brand-50 dark:bg-zinc-800':'border-zinc-200 dark:border-zinc-800')}>
   <strong>{r.term}</strong> · {r.articleCount} 篇文章{r.media.length?' · '+r.media.join('、'):''}
   {r.displayExclusion&&<span className={'block '+styles.note}>目前靜態顯示排除：{r.displayExclusion}</span>}
  </button></li>)}</ul>}
 </div>;
}
/** The selected snapshot identity, shown read-only exactly as returned (original term, version, key). */
export function SelectedVocabulary({version,choice}:{version:string;choice:VocabularyChoice}){
 return <div role="group" className="grid gap-2 rounded-lg border border-brand-600 p-3" aria-label="已選擇的詞彙">
  <label className="grid gap-1">原始詞彙（唯讀）<input readOnly className={styles.field} value={choice.term}/></label>
  <label className="grid gap-1">詞彙版本（唯讀）<input readOnly className={styles.field+' font-mono'} value={version}/></label>
  <label className="grid gap-1">詞彙鍵（唯讀，快照原樣）<input readOnly className={styles.field+' font-mono'} value={choice.key}/></label>
  <p className={styles.note}>來源：{sourceLink}{choice.upstreamId?` · 上游編號 ${choice.upstreamId}`:''} · {choice.articleCount} 篇文章。版本與詞彙鍵直接取自 API 回應，未在瀏覽器推導。</p>
 </div>;
}
export function ExecutionView({result}:{result:ReviewExecution}){
 return <section role="status" className={styles.card+' grid gap-2'}>
  <h3 className="font-semibold">{result.replayed?'已確認：此請求先前已寫入覆核紀錄（重送未重複建立）':'已寫入覆核紀錄'}</h3>
  <NotAppliedBadge/>
  <p>原始詞彙：<strong>{result.review.evidence.rawTerm}</strong> · {decisionLabels[result.review.decision]} · {statusLabels[result.review.status]} · 修訂 {result.review.revision}</p>
  <p className={styles.note}>覆核與稽核紀錄已保存，原始詞彙與命中證據保留。是否會影響排行，請看上方「目前狀態」。</p>
 </section>;
}
