import Link from 'next/link';
import type {Search} from '@/lib/api';
import {queryString} from '@/lib/query-string';
import {count} from '@/lib/format';
import {reportStyle as ui} from '@/lib/report-styles';
export interface PaginationCollection {
 total:number|null;limit:number;offset:number;
 hasNext?:boolean;totalStatus?:'exact'|'not-computed'|'unavailable';rows?:unknown[];
}
/** Search pages may omit a full-history count; navigation uses the API's extra row. */
export function Pagination({collection,search,path}:{collection:PaginationCollection;search:Search;path:string}){
 const {total,limit,offset}=collection,unknown=total===null;
 const hasNext=collection.hasNext??(!unknown&&offset+limit<total),withinOffsetBound=offset+limit<=100000;
 if(!unknown&&total<=limit&&offset===0&&!hasNext)return null;
 const shown=collection.rows?.length;
 // A search reads one extra row to test for continuation. This is distinct
 // from an exact archive count, which may not have run.
 if(unknown && collection.totalStatus==='not-computed' && collection.hasNext===false && offset===0 && shown!==undefined)
  return shown ? <p className="my-4 text-center text-sm text-zinc-600 dark:text-zinc-400">已列出本次查詢的 {count(shown)} 筆影片，沒有下一頁。</p> : null;
 if(offset>0&&shown===0)return <nav className="my-4 space-y-3 rounded-xl border border-zinc-300 p-4 text-sm dark:border-zinc-700" aria-label="頁碼">
  <p className="text-base font-semibold">{!unknown&&offset>=total?'已超出最後一頁':'目前頁面沒有資料'}</p>
  <p>目前從第 {count(offset+1)} 筆開始{unknown?(collection.totalStatus==='unavailable'?'，總數暫時無法取得':'，總數未計算'):'，共 '+count(total)+' 筆'}。回到第一頁會保留原有篩選條件。</p>
  <div className="flex flex-wrap gap-2">
   <Link className={ui.primary} href={path+queryString({...search,offset:undefined})}>{unknown&&offset<=limit?'← 上一頁（回第一頁）':'回第一頁'}</Link>
   {(unknown||offset-limit<total)&&offset>limit&&<Link className={ui.button} href={path+queryString({...search,offset:String(offset-limit)})}>← 上一頁</Link>}
  </div>
 </nav>;
 const range=shown===0?'目前頁面沒有資料':shown!==undefined?`第 ${count(offset+1)}–${count(offset+shown)} 筆`:!unknown&&offset<total?`第 ${count(offset+1)}–${count(Math.min(offset+limit,total))} 筆`:'目前頁面沒有資料';
 return <nav className="my-4 flex flex-wrap items-center justify-between gap-3 text-sm" aria-label="頁碼">
  <div className="space-y-1 text-zinc-600 dark:text-zinc-400">
   <p>{unknown?(collection.totalStatus==='unavailable'?'總數暫時無法取得':'總數未計算'):`共 ${count(total)} 筆`} · {range}</p>
   {unknown&&<p className="text-xs">依目前篩選條件顯示符合的影片，未另外縮短日期範圍。</p>}
  </div>
  <div className="flex flex-wrap gap-2">
   {offset>0&&<Link className={ui.button} href={`${path}${queryString({...search,offset:String(Math.max(0,offset-limit))})}`} scroll={false}>← 上一頁</Link>}
   {hasNext&&withinOffsetBound&&<Link className={ui.button} href={`${path}${queryString({...search,offset:String(offset+limit)})}`} scroll={false}>下一頁 →</Link>}
   {hasNext&&!withinOffsetBound&&<span>已達可瀏覽頁數上限，請縮小篩選範圍。</span>}
  </div>
 </nav>;
}
