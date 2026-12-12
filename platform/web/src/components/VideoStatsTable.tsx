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
 // One table, so the older days share its headers and column widths; the toggle below reveals
 // their row group (CSS :has, no script).
 return <div className="group/days">
  <TableScroller label="每日統計，可左右捲動">
   <table className={'w-full min-w-[20rem] text-left text-sm '+table.nowrap}>
    <thead className="text-xs text-zinc-600 dark:text-zinc-400"><tr><th scope="col" className={table.leadHead}>日期</th><th scope="col" className={table.num}>累計觀看</th><th scope="col" className={table.num}>喜歡</th><th scope="col" className={table.num}>留言</th></tr></thead>
    <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">{recent.map(row)}</tbody>
    {older.length>0&&<tbody id="older-days" className="hidden divide-y divide-zinc-100 border-t border-zinc-100 group-has-[details[open]]/days:table-row-group dark:divide-zinc-800 dark:border-zinc-800">{older.map(row)}</tbody>}
   </table>
  </TableScroller>
  {older.length>0&&<details className="group/older text-sm"><summary aria-controls="older-days" className={'cursor-pointer py-2 '+ui.link}><span className="group-open/older:hidden">較早的 {count(older.length)} 天</span><span className="hidden group-open/older:inline">收合較早的日期</span></summary></details>}
 </div>;
}
