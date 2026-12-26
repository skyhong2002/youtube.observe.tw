import {AccountError} from '@/lib/account-client';
import {parseChannelSource,sourceVideoId} from '../../../../../shared/channel-admin';
/** Rules of the editorial form that do not need React. The field rules mirror shared/editorial/contracts.ts. */
export type Action='create'|'rename'|'attach'|'refresh'|'merge'|'split'|'candidate.submit'|'candidate.approve'|'candidate.reject';
export type Source={kind:string;sourceId:string;headline?:string;url?:string;sourceVersion?:string};
export const actions:[Action,string][]=[['create','建立事件'],['rename','重新命名'],['attach','加入來源'],['refresh','更新已引用來源快照'],['merge','合併事件'],['split','拆分事件'],['candidate.submit','提名頻道'],['candidate.approve','核准頻道'],['candidate.reject','拒絕頻道']];
export const actionLabel=(action:Action)=>actions.find(([value])=>value===action)![1];
export const picksEvent=(action:Action)=>!['create'].includes(action)&&!action.startsWith('candidate.');
export const picksCandidate=(action:Action)=>action==='candidate.approve'||action==='candidate.reject';
export const needsTitle=(action:Action)=>['create','rename','split','candidate.submit'].includes(action);
export const needsSources=(action:Action)=>['create','attach','refresh'].includes(action);
/** Where each kind of source number is found, with an example. The numbers in the examples are made up. */
export const sourceGuides:Record<string,{example:string;hint:string;pattern:RegExp;wrong:string}>={
 video:{example:'abcdefghijk',hint:'影片網址 watch?v= 後面的 11 個字元。可以直接貼上整個 YouTube 影片網址。',pattern:/^[A-Za-z0-9_-]{11}$/,wrong:'YouTube 影片編號是 11 個字元，請貼上影片網址或只填編號。'},
 daily:{example:'123:0',hint:'格式是「每日分析編號:事件順序」。編號在網址 /ai/days/123/events 裡；順序從 0 開始，123:0 是那份分析的第一個事件。',pattern:/^[1-9]\d{0,14}:(?:0|[1-9]\d{0,3})$/,wrong:'請填「每日分析編號:事件順序」，例如 123:0。順序從 0 開始。'},
 event:{example:'456',hint:'事件分析網址 /ai/events/456 裡的數字。網址後面帶有 ?event= 時，請改用「每日分析事件」。',pattern:/^[1-9]\d{0,14}$/,wrong:'事件分析編號只有數字，例如 456。帶有 ?event= 的網址請改用「每日分析事件」。'},
 story:{example:'789',hint:'推播故事在資料庫裡的數字編號，沒有公開網址可查。',pattern:/^[1-9]\d{0,14}$/,wrong:'推播故事編號只有數字，例如 789。'},
 article:{example:'1234567890',hint:'新文易數的文章數字編號。快照版本可在詞彙頁的「同步版本」找到。',pattern:/^\d{1,24}$/,wrong:'新聞文章編號只有數字，最多 24 位。'},
};
/** The number inside a pasted address where the address says which one it is; anything else stays as typed. */
export function normalizeSourceId(kind:string,input:string):string{
 const text=input.trim();
 if(kind==='video'){if(sourceGuides.video!.pattern.test(text))return text;const source=parseChannelSource(text);return (source&&sourceVideoId(source))||text;}
 if(kind==='event')return /^(?:https:\/\/youtube\.observe\.tw)?\/ai\/events\/([1-9]\d{0,14})\/?$/.exec(text)?.[1]??text;
 return text;
}
export interface LinkedSource {id:string;headline:string;kind:string;source_id:string}
/** Why this source cannot be added, or ''. `linked` is what the chosen event already cites, null when unknown.
 * The server checks all of it again; this only saves a refused preview. */
export function sourceProblem(action:Action,kind:string,sourceId:string,sources:Source[],linked:LinkedSource[]|null):string{
 const id=normalizeSourceId(kind,sourceId);if(!id)return '';
 const guide=sourceGuides[kind];if(guide&&!guide.pattern.test(id))return guide.wrong;
 if(sources.some(s=>s.kind===kind&&s.sourceId===id))return '這個來源已經在下方清單裡。';
 const cited=linked?.some(s=>s.kind===kind&&s.source_id===id);
 if(action==='attach'&&cited)return '這個事件已經引用這個來源。要更新內容，請改用「更新已引用來源快照」。';
 if(action==='refresh'&&linked&&!cited)return '這個事件沒有引用這個來源。要新增引用，請改用「加入來源」。';
 return '';
}
export interface Draft {action:Action;id:string;target:string;title:string;channel:string;reason:string;sources:Source[];selected:string[]}
/** What still has to be filled in before a preview can be asked for, in the order of the form. */
export function missingFields(d:Draft):string[]{
 return [
  picksEvent(d.action)&&!d.id&&'事件',
  picksCandidate(d.action)&&!d.id&&'待審頻道',
  needsTitle(d.action)&&!d.title.trim()&&(d.action==='candidate.submit'?'頻道名稱':'事件名稱'),
  d.action==='candidate.submit'&&!d.channel.trim()&&'YouTube 頻道 ID',
  d.action==='merge'&&!d.target&&'合併到的事件',
  d.action==='split'&&!d.selected.length&&'要移至新事件的來源',
  needsSources(d.action)&&!d.sources.length&&'至少一個來源',
  !d.reason.trim()&&'異動理由',
 ].filter((value):value is string=>typeof value==='string');
}
/** A refusal from the editorial API, with the status that tells a refusal from a lost answer. */
export class EditorialError extends AccountError{constructor(code:string,public readonly status:number){super(code);}}
/** Whether an execute attempt may be sent again unchanged. The request ID makes that a replay, never a second
 * change. A definite refusal is not retryable: its preview has to be made again. */
export function executeRetry(error:unknown):'uncertain'|'later'|'no'{
 if(!(error instanceof EditorialError)||error.status>=500)return 'uncertain';
 return error.code==='WRITER_BUSY'||error.status===429?'later':'no';
}
/** Only the latest request may report back. Starting another one, or cancelling because a field changed,
 * aborts the one in flight and makes its late answer worthless. */
export function latestRequest(){
 let current:AbortController|null=null;
 return {
  begin(){current?.abort();const mine=new AbortController();current=mine;return {signal:mine.signal,isCurrent:()=>current===mine};},
  cancel(){current?.abort();current=null;},
 };
}
