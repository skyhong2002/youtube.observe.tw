import type {AccountUserInfo} from '../../../../../shared/account-contracts';
export const accountName=(u:Pick<AccountUserInfo,'name'|'email'>)=>u.name??u.email;
export const roleLabel=(u:Pick<AccountUserInfo,'disabled'|'role'|'adminSource'>)=>u.disabled?'帳號停用':u.role==='admin'?(u.adminSource==='config'?'管理員＊':'管理員'):'讀者';
/** What the star after 管理員 means, for the line above the list. */
export const STAR_NOTE='＊ 由伺服器設定指定的管理員，不能在這裡變更身分。';
/** Why this account's role cannot be changed here, or null when it can. The server applies the same rules. */
export function roleLock(u:Pick<AccountUserInfo,'id'|'disabled'|'adminSource'>,selfId:number|undefined):{short:string;reason:string}|null{
 if(u.disabled)return {short:'已停用',reason:'帳號已停用，不能變更身分。'};
 if(u.adminSource==='config')return {short:u.id===selfId?'你的帳號，伺服器設定':'伺服器設定',reason:(u.id===selfId?'這是你目前登入的帳號，':'')+'由伺服器設定為管理員，不能在這裡變更身分。'};
 if(u.id===selfId)return {short:'你的帳號',reason:'這是你目前登入的帳號。不能變更自己的身分，需要時請其他管理員調整。'};
 return null;
}
/** Search matches the display name or the email address. */
export function accountMatches(u:Pick<AccountUserInfo,'name'|'email'>,query:string){const q=query.trim().toLowerCase();return !q||u.email.toLowerCase().includes(q)||(u.name??'').toLowerCase().includes(q);}
/** The role this account would get, and what that changes for them. */
export function roleChange(u:Pick<AccountUserInfo,'role'|'name'|'email'>){
 const admin=u.role!=='admin',who=u.name?`${u.name}（${u.email}）`:u.email;
 return admin?{role:'admin' as const,label:'設為管理員',from:'讀者',to:'管理員',title:`將 ${who} 設為管理員？`,effect:'管理員可以加入內容、編輯頻道標籤、覆核關鍵字，也能調整其他帳號的身分。',done:`已將 ${who} 設為管理員。`}
  :{role:'reader' as const,label:'設為讀者',from:'管理員',to:'讀者',title:`將 ${who} 設為讀者？`,effect:'對方將不能再使用管理後台；追蹤、收藏與 API 金鑰會保留。',done:`已將 ${who} 設為讀者。`};
}
