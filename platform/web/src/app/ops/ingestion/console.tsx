'use client';
import { useId, useState, type ReactNode } from 'react';
import { WorkflowOptions, jobInfo } from './WorkflowOptions';
import TableScroller from '@/components/TableScroller';
import { ErrorNotice } from '@/components/reader/StateNotice';
import { button, card, field, muted, primary } from '@/components/reader/styles';
import { commandId } from '@/lib/account-client';
import { dateTime } from '@/lib/format';
import { table } from '@/lib/table-styles';
import { OpsError, confirmedQueue, afterEdit, opsMessage, parseOptions, previewPassed, queueState, startStep, submissionUnknown, withOutcome, withSubmission, type Outcome, type Outcomes, type Step } from './messages';
interface Inventory {jobs:{key:string;implementation:string;execution:string;schedule:string|null}[];policy:{enabled?:boolean;productionEnabled?:boolean;schedulerEnabled?:boolean;allowlist?:string[];typescriptOwners?:string[]};}
interface History {source:string|null;scope:string;rows:{id:string|null;status:string;updatedAt:string|null}[];hasMore:boolean;note:string;relatedWorkflows?:string[];}

function StepCard({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return <section aria-labelledby={id} className={`${card} grid min-w-0 gap-4 p-4 sm:p-5`}><h2 id={id} className="text-lg font-semibold">{title}</h2>{children}</section>;
}
export function OutcomeView({ outcome }: { outcome: Outcome }) {
  return <div className="grid min-w-0 gap-2">
    {outcome.failed ? <ErrorNotice className="" message={outcome.text} /> : <p role="status" className="mb-0 text-emerald-800 dark:text-emerald-200">{outcome.text}</p>}
    {outcome.detail !== undefined && <details open><summary className={`min-h-8 cursor-pointer ${muted}`}>伺服器回應</summary><pre className="mt-1 max-w-full whitespace-pre-wrap rounded-lg bg-zinc-100 p-3 text-xs [overflow-wrap:anywhere] dark:bg-zinc-800">{JSON.stringify(outcome.detail, null, 2)}</pre></details>}
  </div>;
}

export function PendingLookups({outcomes,disabled,lookup}:{outcomes:Outcomes;disabled:boolean;lookup:(queueId:string,context?:string)=>void}){
  return outcomes.unresolved && Array.from(outcomes.unresolved, ([key,outcome])=>{
    const {queueId,context}=outcome;
    return <div key={key} className="grid min-w-0 justify-items-start gap-2">
      <OutcomeView outcome={outcome}/>
      {queueId && <button type="button" className={button} disabled={disabled} onClick={()=>lookup(queueId,context)}>更新佇列狀態<span className="sr-only">　{context}</span></button>}
    </div>;
  });
}

export default function IngestionConsole() {
  const [token, setToken] = useState(''), [jobs, setJobs] = useState<string[]>([]), [job, setJob] = useState(''), [runId, setRunId] = useState('');
  const [queuedId, setQueuedId] = useState('');
  const [inventory,setInventory]=useState<Inventory|null>(null),[history,setHistory]=useState<History|null>(null);
  const [options, setOptions] = useState('{}'), [checked, setChecked] = useState(''), [outcomes, setOutcomes] = useState<Outcomes>({}), [busy, setBusy] = useState<Step | null>(null);
  const id = useId(), parsed = parseOptions(options), locked = busy !== null;
  const begin = (step: Step) => { setBusy(step); setOutcomes(all => startStep(all, step)); }, report = (outcome: Outcome) => setOutcomes(all => withOutcome(all, outcome));
  function payload() { if (!parsed.ok) throw new Error('Invalid options'); return JSON.stringify({ workflow: job, id: runId, input: { options: parsed.value } }); }
  async function request(path: string, body?: string) {
    const response = await fetch(`/api/ops/${path}`, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body } : {}), cache: 'no-store', signal: AbortSignal.timeout(15000) });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new OpsError(typeof data?.error?.code === 'string' ? data.error.code : '', response.status, typeof data?.error?.queueId === 'string' ? data.error.queueId : undefined);
    if (data === null) throw new Error('Unreadable response');
    return data;
  }
  async function inspect() {
    begin('inspect');
    try {
      const [data,inspection] = await Promise.all([request('workflows'),request('ingestion')]); setJobs(data.workflows);setInventory(inspection);
      report({ step: 'inspect', failed: false, text: `已載入 ${data.workflows.length} 項工作與授權設定。實際排程狀態尚未檢查，不會建立定期排程。` });
    } catch (error) { report({ step: 'inspect', failed: true, text: opsMessage(error) }); setChecked(''); }
    finally { setBusy(null); }
  }
  async function run(action: 'preview' | 'enqueue') {
    if (!parsed.ok) return;
    const body = payload();
    // Only the exact text that passed the check may be queued.
    if (action === 'enqueue' && checked !== body) { setChecked(''); report({ step: 'run', failed: true, text: '參數已變更，請重新檢查。' }); return; }
    const step = action === 'preview' ? 'preview' : 'run';
    begin(step);
    try {
      const data = await request(`workflows/${step}`, body);
      if (step === 'preview') { setChecked(body); report(previewPassed(data)); return; }
      if (typeof data.id === 'string') setQueuedId(data.id);
      setChecked('');
      setOutcomes(all => withSubmission(all, job, runId, { step, failed: data.status === 'failed', text: `佇列已接受，送出時的狀態：${queueState(data.status)}。這不代表資料已更新。`, detail: data }));
    } catch (error) {
      if (step === 'run' && error instanceof OpsError && error.queueId) setQueuedId(error.queueId);
      const text = opsMessage(error, step === 'run');
      const priorFailure = error instanceof OpsError && ['PREVIOUS_RUN_FAILED','FAILED_REQUIRES_RESUME'].includes(error.code);
      if (step === 'run' && (submissionUnknown(error) || priorFailure)) {
        const queueId = error instanceof OpsError ? error.queueId : undefined;
        setOutcomes(all => withSubmission(all, job, runId, { step, failed: true, unknown: !priorFailure, queueId, text }));
      }
      else report({ step, failed: true, text });
      setChecked('');
    } finally { setBusy(null); }
  }
  async function queueStatus(queueId:string, context?:string) {
    const prefix = context ? context + ' · ' : '';
    begin('queue');
    try { const data = await request(`workflows/jobs/${encodeURIComponent(queueId)}`); setOutcomes(all => confirmedQueue(all, queueId, { step: 'queue', failed: data.failed === true, text: prefix + `佇列狀態：${queueState(data.state)}。資料是否更新請核對工作紀錄。`, detail: data })); }
    catch (error) { report({ step: 'queue', failed: true, text: prefix + opsMessage(error) }); }
    finally { setBusy(null); }
  }
  async function readHistory() {
    begin('history'); setHistory(null);
    try { setHistory(await request('ingestion/history?'+new URLSearchParams({workflow:job}))); }
    catch (error) { report({ step: 'history', failed: true, text: opsMessage(error) }); }
    finally { setBusy(null); }
  }
  function invalidate(change: () => void) { change(); setChecked(''); setQueuedId('');setHistory(null);setOutcomes(afterEdit); }
  const shown = (step: Step) => outcomes[step] && <OutcomeView outcome={outcomes[step]} />;
  const missing = !token ? '請先輸入管理憑證並載入工作清單。' : !jobs.length ? '請先載入工作清單。' : !job ? '請選擇工作。' : !runId ? '請填寫本次執行編號。' : '';
  return <div className="grid min-w-0 gap-4">
    <StepCard title="1. 管理憑證">
      <form className="grid gap-3" onSubmit={e => { e.preventDefault(); if (token && !locked) void inspect(); }}>
        <label className="grid max-w-xl gap-1 font-medium">管理憑證<input className={`${field} w-full font-normal`} disabled={locked} type="password" autoComplete="off" aria-describedby={`${id}-token`} value={token} onChange={e => invalidate(() => (setToken(e.target.value),setInventory(null),setJobs([]),setJob('')))} /></label>
        <p id={`${id}-token`} className={`mb-0 ${muted}`}>憑證僅保存在目前頁面的記憶體，不儲存於瀏覽器。正式環境仍須設定工作授權。</p>
        <div className="flex flex-wrap gap-2"><button type="submit" className={jobs.length ? button : primary} disabled={locked || !token}>{busy === 'inspect' ? '載入中…' : '載入工作清單'}</button><button type="button" className={button} disabled={locked || !token} onClick={() => { invalidate(() => { setToken(''); setInventory(null); setJobs([]); setJob(''); }); report({ step: 'inspect', failed: false, text: '管理憑證已清除。' }); }}>清除憑證</button></div>
      </form>
      {shown('inspect')}
    </StepCard>
    <StepCard title="2. 檢查參數並加入佇列">
      <label className="grid max-w-xl gap-1 font-medium">工作<select className={`${field} w-full font-normal`} disabled={locked || !jobs.length} value={job} onChange={e => invalidate(() => { setJob(e.target.value); setRunId(`ops-${commandId()}`); setOptions('{}'); })}><option value="">{jobs.length ? '請選擇' : '尚未載入工作清單'}</option>{jobs.map(name => <option key={name} value={name}>{jobInfo[name]?`${jobInfo[name].name} · ${name}`:name}</option>)}</select></label>
      <label className="grid max-w-xl gap-1 font-medium">本次執行編號<input className={`${field} w-full font-mono font-normal disabled:cursor-not-allowed disabled:bg-zinc-100 dark:disabled:bg-zinc-800`} disabled={locked || !job} maxLength={100} autoComplete="off" spellCheck={false} value={runId} onChange={e => invalidate(() => setRunId(e.target.value))} />{runId && <span className={`select-all break-all font-mono text-xs font-normal sm:hidden ${muted}`}>{runId}</span>}</label>
      <WorkflowOptions key={job} job={job} disabled={locked || !job} options={options} parsed={parsed} description={`${id}-options`} onChange={text=>invalidate(()=>setOptions(text))}/>
      <div id={`${id}-options`} className={`grid gap-1 ${muted}`}>{!parsed.ok && <p role="alert" className="mb-0 text-red-700 dark:text-red-300">{parsed.message}</p>}<p className="mb-0">{!job?'影片及頻道統計可直接填欄位，其他工作使用 JSON。':job.startsWith('ai.')?'AI 工作須明確填入台北時間 from、to 與適用條件。':''}檢查參數不會呼叫來源 API 或更新資料。</p></div>
      {job && parsed.ok && !queuedId && <div className="rounded-md bg-zinc-50 px-3 py-2 dark:bg-zinc-900"><h3 id={`${id}-summary`} className="mb-1 text-sm font-semibold">尚未送出的工作</h3><dl className="mb-0 grid grid-cols-[5rem_minmax(0,1fr)] gap-x-2 gap-y-0.5" aria-labelledby={`${id}-summary`}>
        <dt className={muted}>授權</dt><dd className="m-0">服務憑證（不是你的個人帳號）</dd>
        <dt className={muted}>工作</dt><dd className="m-0 break-all">{jobInfo[job]?.name ?? job}</dd>
        <dt className={muted}>參數</dt><dd className="m-0 break-all">{Object.entries(parsed.value).map(([key,value])=>`${key} = ${typeof value==='string'?value:JSON.stringify(value)}`).join('，') || (job.startsWith('ai.') ? '尚未填寫必要參數' : '未指定')}</dd>
      </dl></div>}
      <div className="flex flex-wrap items-center gap-2"><button type="button" className={checked ? button : primary} disabled={locked || !token || !job || !runId || !parsed.ok} onClick={() => void run('preview')}>檢查參數</button><button type="button" className={checked ? primary : button} disabled={locked || !checked} onClick={() => void run('enqueue')}>加入背景佇列</button>{queuedId && !Array.from(outcomes.unresolved?.values()??[]).some(w=>w.queueId===queuedId) && <button type="button" className={button} disabled={locked || !token} onClick={() => void queueStatus(queuedId)}>更新佇列狀態</button>}</div>
      <p role="status" className={`mb-0 ${muted}`}>{busy === 'preview' || busy === 'run' || busy === 'queue' ? '處理中…' : missing || (!checked && !queuedId ? '參數檢查通過後，才能加入佇列；改動任何欄位都要重新檢查。' : '')}</p>
      <PendingLookups outcomes={outcomes} disabled={locked || !token} lookup={queueStatus}/>
      {shown('preview')}
      {shown('run')}
      {shown('queue')}
    </StepCard>
    <StepCard title="3. 持久化工作紀錄">
      <p className={`mb-0 ${muted}`}>查閱上方選定工作的最近 25 筆紀錄；不顯示來源內容、提示詞或 provider 原始錯誤。這與短期保留的佇列狀態分開。</p>
      <div className="flex flex-wrap items-center gap-2"><button type="button" className={button} disabled={locked||!token||!job} onClick={() => void readHistory()}>{busy === 'history' ? '讀取中…' : '讀取工作紀錄'}</button>{!job && <span className={muted}>請先在上方選擇工作。</span>}</div>
      {shown('history')}
      {history&&<div className="grid min-w-0 gap-3"><p role="status" className="mb-0">{history.note}</p>{history.source&&<p className={`mb-0 [overflow-wrap:anywhere] ${muted}`}>來源：{history.source}</p>}{history.relatedWorkflows&&<p className="mb-0 [overflow-wrap:anywhere]">子工作：{history.relatedWorkflows.join('、')}</p>}{history.rows.length?<TableScroller card label="持久化工作紀錄，可左右捲動"><table className={table.nowrap}><thead><tr><th scope="col" className={table.leadHead}>執行編號</th><th scope="col" className={table.cell}>狀態</th><th scope="col" className={table.cell}>紀錄時間</th></tr></thead><tbody>{history.rows.map((row,i)=><tr className={table.row} key={row.id??i}><td className={table.lead}><div className={table.leadBox}><span className={table.leadText+' block sm:max-w-xs'} title={row.id||undefined}>{row.id||'無法辨識'}</span></div></td><td className={table.cell}>{row.status}</td><td className={table.cell}>{dateTime(row.updatedAt)}</td></tr>)}</tbody></table></TableScroller>:<p className="mb-0">目前沒有可列出的紀錄；這不代表工作從未執行。</p>}{history.hasMore&&<p className="mb-0">另有更早紀錄。完整稽核請依工作手冊查閱持久化紀錄。</p>}</div>}
    </StepCard>
    {inventory && <StepCard title="工作授權與實作狀態">
      <p className="mb-0">資料寫入：{inventory.policy.enabled?'開啟':'未開啟或未設定'}；正式環境寫入：{inventory.policy.productionEnabled?'開啟':'未開啟'}；排程閘門：{inventory.policy.schedulerEnabled?'開啟':'未開啟'}。</p>
      <p className={`mb-0 ${muted}`}>下表時間為舊版排程參考；目前 scheduler 的下次執行時間、provider 連線與剩餘 quota 均未檢查。讀取本頁不發出來源 API 請求。</p>
      <TableScroller card label="工作授權與實作狀態，可左右捲動"><table className={table.nowrap}><thead><tr><th scope="col" className={table.leadHead}>工作</th><th scope="col" className={table.cell}>實作</th><th scope="col" className={table.cell}>入口</th><th scope="col" className={table.cell}>TS 擁有</th><th scope="col" className={table.cell}>正式 allowlist</th><th scope="col" className={table.cell}>舊版排程參考</th></tr></thead><tbody>{inventory.jobs.map(item=><tr className={table.row} key={item.key}><td className={table.lead}><div className={table.leadBox}><span className={table.leadText+' block'} title={item.key}>{item.key}</span></div></td><td className={table.cell}>{item.implementation}</td><td className={table.cell}>{item.execution}</td><td className={table.cell}>{inventory.policy.typescriptOwners?.includes(item.key)?'是':'否'}</td><td className={table.cell}>{inventory.policy.allowlist?.includes(item.key)?'是':'否'}</td><td className={table.cell}>{item.schedule||'—'}</td></tr>)}</tbody></table></TableScroller>
    </StepCard>}
  </div>;
}
