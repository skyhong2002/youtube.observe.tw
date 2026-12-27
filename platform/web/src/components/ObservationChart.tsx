import {TimeChart,type ChartPoint} from './Charts';
import {LongLiveChart} from './LongLiveChart';
import {packLiveSeries} from '@/lib/live-series';
import {count} from '@/lib/format';
import {chartTimeLabel} from '@/lib/chart-window';

/** Valid observations a chart could draw; null and non-finite values are gaps, not points. */
export const observedPoints=(points:ChartPoint[])=>points.filter(p=>p.value!==null&&Number.isFinite(p.value));

/** For the page's method block (ReportMethod notes) when a chart shows a single observation. */
export const SINGLE_OBSERVATION_NOTE='時間序列只有一筆有效觀測時，只列出該值與觀測時間，不畫走勢圖；累積兩筆以上才畫圖。';

/** A video time series, drawn straight on the page. One valid observation has no line to draw, so it shows the
 * value and its time instead of a full chart; two or more (or none) keep TimeChart. */
export function ObservationChart({points,label,unit,videoId}:{points:ChartPoint[];label:string;unit:string;videoId?:string}){
 const observed=observedPoints(points);
 if(observed.length===1){const [point]=observed;return <div className="inline-flex flex-col" role="group" data-observation="single" aria-label={label}>
  <div className="text-xs text-zinc-600 dark:text-zinc-400">目前僅一筆觀測 · <time dateTime={point!.time}>{chartTimeLabel(point!.time)}</time></div>
  <div className="mt-1 text-xl font-semibold tabular-nums leading-tight">{count(point!.value)}<span className="ml-1 text-sm font-normal text-zinc-500">{unit}</span></div>
 </div>;}
 // Pass one compact string across the server/client boundary. The full array
 // would otherwise be serialized again alongside the server-rendered rows.
 if(videoId && points.length>5000)
  return <LongLiveChart key={videoId} packed={packLiveSeries(points)} label={label} unit={unit} videoId={videoId}/>;
 return <TimeChart points={points} label={label} unit={unit}/>;
}
