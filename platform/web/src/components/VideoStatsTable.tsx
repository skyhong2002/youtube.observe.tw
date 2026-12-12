import type {VideoData} from '@/lib/api';
import {count} from '@/lib/format';
import {reportStyle as ui} from '@/lib/report-styles';
import {table} from '@/lib/table-styles';
import {ObservationValue} from './ObservationValue';
import TableScroller from './TableScroller';

/** Days of 每日統計 shown before the rest folds away; a long-running video keeps its whole history. */
const RECENT_DAYS=7;
export function StatsTable({rows}:{rows:VideoData['history']}){
 const row=(r:VideoData['history'][number])=><tr className={table.row} key={r.date}>
  <th scope="row" className={table.lead+' text-left font-normal'}><div className={table.leadBox}>{r.date}</div></th>
  <td className={table.num}><ObservationValue value={r.views}/></td><td className={table.num}><ObservationValue value={r.likes}/></td><td className={table.num}><ObservationValue value={r.comments}/></td>
 </tr>;
 const newest=[...rows].reverse(),recent=newest.slice(0,RECENT_DAYS),older=newest.slice(RECENT_DAYS);
 const head=<thead className="text-xs text-zinc-600 dark:text-zinc-400"><tr><th scope="col" className={table.leadHead}>日期</th><th scope="col" className={table.num}>累計觀看</th><th scope="col" className={table.num}>喜歡</th><th scope="col" className={table.num}>留言</th></tr></thead>;
 return <TableScroller label="每日統計，可左右捲動">
  <table className={'w-full min-w-[20rem] table-fixed text-left text-sm '+table.nowrap}>
   {head}
   <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">{recent.map(row)}</tbody>
  </table>
  {older.length>0&&<details className="text-sm"><summary className={'cursor-pointer py-2 '+ui.link}>較早的 {count(older.length)} 天</summary>
   <table className={'w-full min-w-[20rem] table-fixed text-left text-sm '+table.nowrap}>{head}<tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">{older.map(row)}</tbody></table>
  </details>}
 </TableScroller>;
}
