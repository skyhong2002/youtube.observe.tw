'use client';

import {useMemo,useState} from 'react';
import {chartTimeLabel} from '@/lib/chart-window';
import {unpackLiveSeries} from '@/lib/live-series';
import {table} from '@/lib/table-styles';
import {TimeChart,type ChartPoint} from './Charts';
import {ObservationValue} from './ObservationValue';

const PAGE=200;

/** All points stay on the chart. Only the disclosure's DOM is paginated. */
export function LongLiveChart({packed,label,unit,videoId}:{packed:string;label:string;unit:string;videoId:string}){
 const points=useMemo(()=>unpackLiveSeries(packed),[packed]);
 return <TimeChart points={points} label={label} unit={unit}
  values={<LiveValues points={points} unit={unit} videoId={videoId}/>}/>;
}

function LiveValues({points,unit,videoId}:{points:ChartPoint[];unit:string;videoId:string}){
 const [page,setPage]=useState(0);
 const pages=Math.ceil(points.length/PAGE),start=Math.min(page,pages-1)*PAGE;
 const observed=points.filter(point=>point.value!==null).length;
 return <details className="text-xs text-zinc-600 dark:text-zinc-400">
  <summary className="cursor-pointer py-2">查看數值表格（{points.length} 個時點、{observed} 筆有效觀測）</summary>
  <label className="flex flex-wrap items-center gap-2 py-2">顯示範圍
   <select className="min-h-11 max-w-full rounded-md border px-2" value={start} onChange={event=>setPage(Number(event.target.value)/PAGE)}>
    {Array.from({length:pages},(_,i)=><option key={i} value={i*PAGE}>
     {i*PAGE+1}–{Math.min(points.length,(i+1)*PAGE)} 筆 · {chartTimeLabel(points[i*PAGE]!.time)}
    </option>)}
   </select>
  </label>
  <noscript><a href={'/api/v1/videos/'+encodeURIComponent(videoId)}>查看全部原始觀測（JSON）</a></noscript>
  <table className="w-full text-left text-sm"><thead><tr><th className={table.cell}>觀測時間</th><th className={table.num}>{unit}</th></tr></thead>
   <tbody>{points.slice(start,start+PAGE).map(point=><tr className={table.row} key={point.time}>
    <th scope="row" className={table.cell+' font-normal'}>{chartTimeLabel(point.time)}</th>
    <td className={table.num}><ObservationValue value={point.value}/></td>
   </tr>)}</tbody>
  </table>
 </details>;
}
