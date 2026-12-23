import {outcomeUnknown} from '@/lib/account-client';
export type FeedStatus={active:boolean;createdAt:string|null};
export type Change='POST'|'DELETE';
/** A change whose answer never arrived, with the status known before it was sent. */
export interface Unconfirmed {method:Change;before:FeedStatus}
/** What a failed change means: a definite refusal leaves the status alone, anything else has to be read again
 * before the page may say which address works or offer another change. */
export const unconfirmed=(error:unknown,method:Change,before:FeedStatus):Unconfirmed|null=>outcomeUnknown(error)?{method,before}:null;
export const unconfirmedText=(method:Change)=>method==='POST'
 ?'沒有收到回應，無法確認網址是否已經更換，舊網址可能已失效。請重新讀取狀態再決定下一步。'
 :'沒有收到回應，無法確認私人 RSS 是否已停用。請重新讀取狀態再決定下一步。';
const sameTime=(a:string|null,b:string|null)=>a===b||(a!==null&&b!==null&&Date.parse(a)===Date.parse(b));
/** The sentence after the status was read again: did the lost change happen, and what is left to do? */
export function settledText({method,before}:Unconfirmed,now:FeedStatus):string{
 if(method==='DELETE')return now.active?'剛才的停用沒有生效，現有網址仍然有效。':'私人 RSS 已停用，舊網址不再有效。';
 if(!now.active)return '網址沒有建立成功，私人 RSS 目前未啟用。';
 if(before.active&&sameTime(before.createdAt,now.createdAt))return '網址沒有更換，原本的網址仍然有效。';
 return '新網址已經建立，但沒有傳到這裡，也無法再次顯示。請再換一個網址，才能取得可用的網址。';
}
/** The server's answer to a new address. Anything else is treated as an unanswered request. */
export function parseIssuedFeed(value:unknown):{url:string;createdAt:string}|null{
 const v=value as {url?:unknown;createdAt?:unknown}|null;
 return v&&typeof v==='object'&&typeof v.url==='string'&&v.url&&typeof v.createdAt==='string'?{url:v.url,createdAt:v.createdAt}:null;
}
