/** Plain-language outcomes for the operations console. Codes come from api/src/ops; anything else falls back
 * to the HTTP status, and raw parser, network or server text is never shown as if it were guidance. */
const messages:Record<string,string>={
 UNAUTHORIZED:'管理憑證不正確，請重新輸入。',
 OPS_DISABLED:'這個環境沒有開放資料工作管理。',
 OPS_SERVICE_AUTH_DISABLED:'這個環境沒有開放以管理憑證操作。',
 OPS_SERVICE_CLIENT_REQUIRED:'正式環境不接受從瀏覽器使用管理憑證，請依工作手冊由服務程式執行。',
 ORIGIN_REJECTED:'請求來源未通過驗證，請從本站頁面操作。',
 EXECUTION_GATED:'這項工作目前沒有執行授權，沒有加入佇列。仍可檢查參數與讀取紀錄。',
 INVALID_WORKFLOW_INPUT:'工作參數不符合這項工作的格式，請核對欄位後重新檢查。',
 INVALID_HISTORY_QUERY:'無法查詢這項工作的紀錄，請重新選擇工作。',
 HISTORY_UNAVAILABLE:'工作紀錄暫時無法讀取，請稍後重試。',
 INVALID_QUEUE_ID:'佇列編號無法辨識。',
 JOB_UNOBSERVED:'佇列裡已找不到這筆工作；這不代表已成功，請改查工作紀錄。',
 QUEUE_UNAVAILABLE:'佇列狀態暫時無法讀取，請稍後重試。',
 RUN_ID_CONFLICT:'這個執行編號已用於另一組參數，請換一個編號。',
 PREVIOUS_RUN_FAILED:'這個執行編號先前執行失敗。請先查閱工作紀錄，再用新的編號重新檢查。',
 FAILED_REQUIRES_RESUME:'這個執行編號先前執行失敗，需要依工作手冊從檢查點接續。',
 SUBMISSION_IN_PROGRESS:'相同編號正在送出，請稍後查詢佇列狀態或工作紀錄。',
 SUBMISSION_UNOBSERVED:'無法確認是否已加入佇列。請先查詢佇列狀態與工作紀錄，不要換編號重送。',
 QUEUE_SUBMISSION_FAILED:'無法確認是否已加入佇列。請先讀取工作紀錄；需要重送時沿用相同執行編號。',
};
const UNCERTAIN='沒有收到回應，無法確認是否已加入佇列。請先讀取工作紀錄；需要重送時沿用相同執行編號，不要換編號。';
export class OpsError extends Error{constructor(readonly code:string,readonly status:number,readonly queueId?:string){super(Object.hasOwn(messages,code)?messages[code]!:status>=500?'服務暫時無法使用，請稍後重試。':'請求沒有被接受，請核對內容後重試。');}}
/** `writing` marks the one request that may have taken effect although its answer was lost. */
export function opsMessage(error:unknown,writing=false):string{
 if(error instanceof OpsError)return Object.hasOwn(messages,error.code)?error.message:writing&&error.status>=500?UNCERTAIN:`${error.message}（HTTP ${error.status}）`;
 return writing?UNCERTAIN:'沒有收到有效的回應，請檢查連線後重試。';
}
/** The enqueue may have been accepted although no usable answer came back. */
export const submissionUnknown=(error:unknown)=>!(error instanceof OpsError)||['SUBMISSION_IN_PROGRESS','SUBMISSION_UNOBSERVED','QUEUE_SUBMISSION_FAILED'].includes(error.code)||(error.status>=500&&!Object.hasOwn(messages,error.code));
export type Step='inspect'|'preview'|'run'|'queue'|'history';
/** An outcome is shown in the step that produced it; `detail` keeps the exact server record, and `unknown`
 * marks a submission that was never confirmed. */
export interface Outcome{step:Step;failed:boolean;text:string;detail?:unknown;unknown?:boolean;queueId?:string;context?:string}
export type Outcomes=Partial<Record<Step,Outcome>>&{unresolved?:ReadonlyMap<string,Outcome>};
export const withOutcome=(all:Outcomes,outcome:Outcome):Outcomes=>({...all,[outcome.step]:outcome});
export const previewPassed=(detail:unknown):Outcome=>({step:'preview',failed:false,text:'參數檢查通過。這次檢查只驗證參數，不會送出工作。',detail});
/** Only acceptance of the same workflow and execution ID settles a lost answer. A rejected retry
 * says nothing about whether the earlier request reached the queue. */
export function withSubmission(all:Outcomes,workflow:string,runId:string,outcome:Outcome):Outcomes{
 const key=JSON.stringify([workflow,runId]),unresolved=new Map(all.unresolved);
 if(outcome.unknown){
  const context=`工作 ${workflow}，執行編號 ${runId}`;
  unresolved.set(key,{...outcome,context,queueId:outcome.queueId??unresolved.get(key)?.queueId,text:`${outcome.text}（${context}）`});
  return {...all,unresolved};
 }
 unresolved.delete(key);
 return {...all,unresolved,run:outcome};
}
export function confirmedQueue(all:Outcomes,queueId:string,outcome:Outcome):Outcomes{
 const unresolved=new Map(all.unresolved);
 for(const [key,warning] of unresolved)if(queueId&&warning.queueId===queueId)unresolved.delete(key);
 return {...all,queue:outcome,unresolved};
}
/** A preview only replaces validation feedback. Sending invalidates the preview and older queue reading. */
export function startStep(all:Outcomes,step:Step):Outcomes{const next={...all};delete next[step];if(step==='run'){delete next.preview;delete next.queue;}return next;}
/** Editing a field makes earlier results obsolete, except the warning that a job may already be queued. */
export function afterEdit(all:Outcomes):Outcomes{
 const kept:Outcomes={};
 if(all.run?.unknown)kept.run=all.run;
 if(all.unresolved?.size)kept.unresolved=all.unresolved;
 return kept;
}
export type ParsedOptions={ok:true;value:Record<string,unknown>}|{ok:false;message:string};
/** The options box holds one JSON object; say what is wrong before anything is sent. */
export function parseOptions(text:string):ParsedOptions{
 let value:unknown;try{value=JSON.parse(text);}catch{return {ok:false,message:'參數不是有效的 JSON。請確認括號成對、欄位名稱使用英文雙引號，最後一項後面沒有逗號。'};}
 return value&&typeof value==='object'&&!Array.isArray(value)?{ok:true,value:value as Record<string,unknown>}:{ok:false,message:'參數必須是一個 JSON 物件，例如 {"limit":25}；沒有參數時填 {}。'};
}
const states:Record<string,string>={waiting:'等待執行',active:'執行中',completed:'已完成',failed:'執行失敗',delayed:'延後執行',prioritized:'等待執行',paused:'佇列暫停','waiting-children':'等待子工作',unknown:'狀態不明'};
export const queueState=(value:unknown)=>typeof value==='string'?(Object.hasOwn(states,value)?states[value]!:value):'狀態不明';
