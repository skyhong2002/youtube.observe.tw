'use client';
import {useId,useState,type ReactNode} from 'react';
import TableScroller from '@/components/TableScroller';
import {button,field} from '@/components/reader/styles';
import {table} from '@/lib/table-styles';
type Key=number|string|null;
/** One sortable column; `sort` omitted means the column is shown but not sortable. `detail` columns wait behind
 * 「顯示全部欄位」 so that the main ones fit a desktop page; `card` replaces `cell` where the row is a card. */
export interface SortColumn<T>{key:string;label:string;num?:boolean;time?:boolean;title?:string;detail?:boolean;sort?:(row:T)=>Key;first?:'asc'|'desc';cell:(row:T)=>ReactNode;card?:(row:T)=>ReactNode}
/** How a row reads as a card on phones: `head` names it in full, `main` columns are always shown, and every
 * other column (except those in `skip`, which `actions` covers) opens under 其他資料. */
export interface SortCards<T>{head:(row:T)=>ReactNode;name:(row:T)=>string;main:string[];skip?:string[];actions?:(row:T)=>ReactNode}
/** Plain words for the current order: counts go 多到少, times 新到舊, text by character order. */
export function orderLabel(column:{num?:boolean;time?:boolean},dir:'asc'|'desc'){const [down,up]=column.time?['新到舊','舊到新']:column.num?['多到少','少到多']:['反向','依字序'];return dir==='desc'?down:up;}
/** Missing values stay last in either direction; ties keep the server order. */
export function compareKeys(a:Key,b:Key,dir:'asc'|'desc'){if(a===b)return 0;if(a===null)return 1;if(b===null)return -1;const d=typeof a==='number'&&typeof b==='number'?a-b:String(a).localeCompare(String(b),'zh-Hant');return dir==='asc'?d:-d;}
const firstDir=(c:{num?:boolean;first?:'asc'|'desc'})=>c.first??(c.num?'desc':'asc');
function Values<T>({row,columns}:{row:T;columns:SortColumn<T>[]}){
 return <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5">{columns.map(c=><div key={c.key} className="contents"><dt className="text-zinc-600 dark:text-zinc-400">{c.label}</dt><dd className="m-0 min-w-0 tabular-nums [overflow-wrap:anywhere]">{(c.card??c.cell)(row)}</dd></div>)}</dl>;
}
/** Client-sorted admin table on the shared TableScroller; the first column is the sticky lead. With `cards`,
 * phones get a list of cards instead and can still switch to the full table; both follow the same order.
 * Stays mounted when filters leave no rows, so the chosen sort and page size survive the empty state.
 * The empty message sits below the scrolling area: inside a wide table it would be centred off a phone's screen. */
export default function SortTable<T>({rows,columns,rowKey,label,initial,page,empty='沒有資料。',onClear,summary,cards}:{rows:T[];columns:SortColumn<T>[];rowKey:(row:T)=>string|number;label:string;initial:{key:string;dir:'asc'|'desc'};page?:number;empty?:string;onClear?:()=>void;summary?:string;cards?:SortCards<T>}){
 const [sort,setSort]=useState(initial),[shown,setShown]=useState(page??Number.POSITIVE_INFINITY),[full,setFull]=useState(false),id=useId();
 const sortedBy=columns.find(c=>c.key===sort.key&&c.sort),by=sortedBy?.sort,sorted=by?[...rows].sort((a,b)=>compareKeys(by(a),by(b),sort.dir)):rows,visible=sorted.slice(0,shown);
 const more=sorted.length-visible.length;
 // The column the rows are ordered by is always on screen, or the order could not be read.
 const inTable=full?columns:columns.filter(c=>!c.detail||c.key===sort.key),details=columns.filter(c=>c.detail).length;
 const inCard=cards?columns.filter((c,i)=>cards.main.includes(c.key)||(i>0&&c.key===sort.key)):[],folded=cards?columns.filter((c,i)=>i>0&&!inCard.includes(c)&&!cards.skip?.includes(c.key)):[];
 const flipped=sort.dir==='asc'?'desc':'asc';
 const footer=!sorted.length?<div className="flex flex-wrap items-center justify-center gap-3 border-t border-zinc-200 px-3 py-6 text-sm text-zinc-600 dark:border-zinc-800 dark:text-zinc-400"><p className="mb-0">{empty}</p>{onClear&&<button type="button" className={button} onClick={onClear}>清除條件</button>}</div>:more>0&&page?<div className="border-t border-zinc-200 p-2 text-center dark:border-zinc-800"><button type="button" className="min-h-11 rounded-full px-4 text-sm text-brand-700 hover:bg-zinc-100 dark:text-brand-400 dark:hover:bg-zinc-800" onClick={()=>setShown(n=>n+page)}>再顯示 {Math.min(page,more)} 個（還有 {more} 個）</button></div>:undefined;
 return <div className="min-w-0"><p role="status" className="mb-2 text-sm text-zinc-600 dark:text-zinc-400">{summary?summary+' · ':''}排序：{sortedBy?`${sortedBy.label}（${orderLabel(sortedBy,sort.dir)}）`:'預設'}<span className={cards&&!full?'max-sm:hidden':undefined}>，點欄名可改排序</span></p>
  {cards&&<div className="mb-3 flex flex-wrap items-center gap-2">
   <label htmlFor={id} className="shrink-0 text-sm sm:hidden">排序</label>
   <select id={id} className={field+' flex-1 sm:hidden'} value={sort.key} onChange={e=>{const c=columns.find(c=>c.key===e.target.value);if(c)setSort({key:c.key,dir:firstDir(c)});}}>{columns.filter(c=>c.sort).map(c=><option key={c.key} value={c.key}>{c.label}</option>)}</select>
   {sortedBy&&<button type="button" className={button+' sm:hidden'} onClick={()=>setSort(s=>({...s,dir:flipped}))}>改為{orderLabel(sortedBy,flipped)}</button>}
   <button type="button" className={button+' max-sm:w-full'+(details?'':' sm:hidden')} onClick={()=>setFull(v=>!v)}><span className="sm:hidden">{full?'改看卡片清單':'改看完整表格'}</span><span className="max-sm:hidden">{full?'只看主要欄位':`顯示全部欄位（還有 ${columns.length-inTable.length} 欄）`}</span></button>
  </div>}
  {cards&&!full&&<div className="sm:hidden">
   {visible.length>0&&<ul className="grid gap-3" aria-label={label}>{visible.map(row=><li key={rowKey(row)} className="grid min-w-0 gap-3 rounded-xl border border-zinc-300 bg-white p-4 text-sm dark:border-zinc-800 dark:bg-zinc-900">
    {cards.head(row)}
    <Values row={row} columns={inCard}/>
    {cards.actions?.(row)}
    {folded.length>0&&<details className="group/more border-t border-zinc-200 dark:border-zinc-800"><summary className="flex min-h-11 cursor-pointer items-center gap-1.5 text-zinc-600 dark:text-zinc-400"><span aria-hidden="true" className="transition-transform group-open/more:rotate-180">▾</span>其他資料（{folded.length} 項）<span className="sr-only">：{cards.name(row)}</span></summary><Values row={row} columns={folded}/></details>}
   </li>)}</ul>}
   {footer&&<div className="mt-3">{footer}</div>}
  </div>}
  <div className={cards&&!full?'max-sm:hidden':undefined}><TableScroller card label={label+'，可左右捲動'} footer={footer}>
  <table className={table.nowrap}>
   <thead><tr>{inTable.map((c,i)=>{const active=c.key===sort.key&&!!c.sort;return <th key={c.key} scope="col" className={(i===0?table.leadHead:c.num?'number':'')+' align-middle'} aria-sort={active?(sort.dir==='asc'?'ascending':'descending'):undefined} title={c.title}>
    {c.sort?<button type="button" className={'relative min-h-8 hover:text-brand-700 dark:hover:text-brand-400 '+(active?'font-semibold text-zinc-900 dark:text-zinc-100':'')} onClick={()=>setSort(s=>s.key===c.key?{key:c.key,dir:s.dir==='asc'?'desc':'asc'}:{key:c.key,dir:firstDir(c)})}>{c.label}{active&&<span aria-hidden="true" className="absolute inset-y-0 left-full flex items-center pl-0.5">{sort.dir==='asc'?'↑':'↓'}</span>}</button>:c.label}
   </th>;})}</tr></thead>
   <tbody>{visible.map(row=><tr key={rowKey(row)} className={table.row}>{inTable.map((c,i)=><td key={c.key} className={(i===0?table.lead:c.num?'number':'')+' align-middle'}>{i===0?<div className={`${table.leadBox} flex items-center gap-2`}>{c.cell(row)}</div>:c.cell(row)}</td>)}</tr>)}</tbody>
  </table>
 </TableScroller></div></div>;
}
