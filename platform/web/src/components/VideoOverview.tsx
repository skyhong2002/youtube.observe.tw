import Link from 'next/link';
import type {ReportMeta as Meta,VideoData} from '@/lib/api';
import {compact,count,dateTime,youtubeUrl} from '@/lib/format';
import {reportStyle as ui} from '@/lib/report-styles';
import {table} from '@/lib/table-styles';
import {COMMENTS_PUBLISHED} from '@/lib/comments-launch';
import {Heading,DataNotice,SectionHeading} from './ReportUI';
import {VideoThumbnail} from './VideoThumbnail';
import {ObservationChart,observedPoints,SINGLE_OBSERVATION_NOTE} from './ObservationChart';
import {ObservationValue} from './ObservationValue';
import {ChannelSourceLabel,hasSource} from './ChannelSource';
import SaveButton from './reader/SaveButton';
import {pill,pillOff} from '@/lib/pill-styles';
import {VideoRefreshControl} from './admin/VideoRefreshControl';
import {VideoCommentSummary} from './VideoCommentSummary';
import {VideoTagEvidence} from './VocabularyReport';
import TableScroller from './TableScroller';
import {ReportMethod} from './ReportMethod';

/** Days of 每日統計 shown before the rest folds away; a long-running video keeps its whole history. */
const RECENT_DAYS=7;
/** Lines of 影片說明 shown before 展開全文. */
const DESCRIPTION_LINES=12;

function Stat({label,value,unit,detail}:{label:string;value:React.ReactNode;unit?:string;detail?:string}){
 return <div className="min-w-0"><dt className="text-xs text-zinc-600 dark:text-zinc-400">{label}</dt>
  <dd className="mt-0.5 whitespace-nowrap text-xl font-semibold tabular-nums leading-tight">{value}{unit&&<span className="ml-1 text-sm font-normal text-zinc-500">{unit}</span>}</dd>
  {detail&&<dd className="mt-0.5 text-xs text-zinc-500">{detail}</dd>}</div>;
}

function StatsTable({rows}:{rows:VideoData['history']}){
 const row=(r:VideoData['history'][number])=><tr className={table.row} key={r.date}>
  <th scope="row" className={table.lead+' text-left font-normal'}><div className={table.leadBox}>{r.date}</div></th>
  <td className={table.num}><ObservationValue value={r.views}/></td><td className={table.num}><ObservationValue value={r.likes}/></td><td className={table.num}><ObservationValue value={r.comments}/></td>
 </tr>;
 const newest=[...rows].reverse(),recent=newest.slice(0,RECENT_DAYS),older=newest.slice(RECENT_DAYS);
 const head=<thead className="text-xs text-zinc-600 dark:text-zinc-400"><tr><th scope="col" className={table.leadHead}>日期</th><th scope="col" className={table.num}>累計觀看</th><th scope="col" className={table.num}>喜歡</th><th scope="col" className={table.num}>留言</th></tr></thead>;
 return <TableScroller label="每日統計，可左右捲動">
  <table className={'w-full min-w-[20rem] text-left text-sm '+table.nowrap}>
   {head}
   <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">{recent.map(row)}</tbody>
  </table>
  {older.length>0&&<details className="text-sm"><summary className={'cursor-pointer py-2 '+ui.link}>較早的 {count(older.length)} 天</summary>
   <table className={'w-full min-w-[20rem] text-left text-sm '+table.nowrap}><tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">{older.map(row)}</tbody></table>
  </details>}
 </TableScroller>;
}

function Description({text}:{text:string}){
 const body='whitespace-pre-wrap text-sm leading-relaxed text-zinc-700 dark:text-zinc-300',lines=text.split('\n');
 if(lines.length<=DESCRIPTION_LINES+2)return <p className={body} style={{overflowWrap:'anywhere'}}>{text}</p>;
 // The excerpt is the summary, so opening replaces it with the whole text in reading order.
 return <details className="group">
  <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
   <p className={body+' group-open:hidden'} style={{overflowWrap:'anywhere'}}>{lines.slice(0,DESCRIPTION_LINES).join('\n')}…</p>
   <span className={'mt-1 inline-block text-sm '+ui.link}><span className="group-open:hidden">展開全文</span><span className="hidden group-open:inline">收合說明</span></span>
  </summary>
  <p className={body+' mt-2'} style={{overflowWrap:'anywhere'}}>{text}</p>
 </details>;
}

/** /videos/:id: the video, its observations and its daily statistics on one page (the former
 * 觀測分析 tab only repeated these). Sections are separated by headings and space, not boxes. */
export function VideoOverview({data,meta,path,description}:{data:VideoData;meta:Meta;path:string;description?:string}){
 const v=data.video,views=data.history.map(item=>({time:item.date,value:item.views})),live=data.liveHistory.map(item=>({time:item.time,value:item.viewers}));
 const peak=live.reduce<number|null>((max,p)=>p.value!==null&&Number.isFinite(p.value)&&(max===null||p.value>max)?p.value:max,null);
 // The heading's 更新於 is the page's latest record; the video's own record time is named
 // only when it differs (e.g. a newer comment batch), never as a second identical line.
 const recorded=dateTime(v.updatedAt),updated=meta.updatedAt?dateTime(meta.updatedAt):null;
 const source={channelId:v.channelId,channelTitle:v.channelTitle,channelAvatar:v.channelAvatar??null};
 const duration=data.durationSeconds===null?'':`${Math.floor(data.durationSeconds/60)}:${String(data.durationSeconds%60).padStart(2,'0')}`;
 return <>
  <Heading title={v.title||'影片標題尚未取得'} meta={meta}
   lead={<>{hasSource(source)?<ChannelSourceLabel source={source} size={20}/>:'頻道名稱尚未取得'} · 發布於 {dateTime(v.publishedAt)}{v.updatedAt&&recorded!==updated&&<> · 資料最後記錄 {recorded}</>}</>}/>
  <DataNotice meta={meta}/>
  <div className="mb-2 mt-5 grid gap-5 sm:grid-cols-[minmax(0,320px)_minmax(0,1fr)] sm:items-center">
   <a className="block aspect-video w-full overflow-hidden rounded-lg" href={youtubeUrl(v.youtubeUrl)} target="_blank" rel="noopener noreferrer" aria-label="在 YouTube 開啟原始影片"><VideoThumbnail videoId={v.id} fill priority sizes="(max-width: 640px) 100vw, 320px"/></a>
   <div className="flex min-w-0 flex-col gap-4">
    <dl className="grid grid-cols-3 gap-x-4 gap-y-3 sm:flex sm:flex-wrap sm:gap-x-10">
     <Stat label="觀看數" value={compact(v.views)} unit="次"/>
     <Stat label="喜歡" value={count(v.likes)} unit="次"/>
     <Stat label="YouTube 留言" value={count(v.comments)} unit="則"/>
     {data.durationSeconds!==null&&<Stat label="長度" value={duration} detail={data.captionAvailable?'來源提供字幕':undefined}/>}
     {peak!==null&&<Stat label="直播最高同時在線" value={count(peak)} unit="人"/>}
    </dl>
    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
     <a className={pill+' '+pillOff+' max-sm:px-2.5'} href={youtubeUrl(v.youtubeUrl)} target="_blank" rel="noopener noreferrer">YouTube 原始影片 ↗</a>
     <Link className={pill+' '+pillOff+' max-sm:px-2.5'} href={`/compare/titles?left=${encodeURIComponent(v.id)}`}>比較影片標題用語</Link>
     <SaveButton kind="video" target={v.id}/>
    </div>
   </div>
  </div>
  <VideoRefreshControl key={v.id} videoId={v.id}/>
  {COMMENTS_PUBLISHED&&<VideoCommentSummary summary={data.commentSummary} id={v.id}/>}
  <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:gap-x-12">
   <div className="min-w-0">
    {observedPoints(live).length>0&&<section><SectionHeading title="直播同時在線"/><ObservationChart points={live} label="直播同時在線觀測" unit="人"/></section>}
    {observedPoints(views).length>1&&<section><SectionHeading title="觀看數走勢"/><ObservationChart points={views} label="影片累計觀看數觀測" unit="次"/></section>}
    {/* One day only repeats the numbers above; the empty case says so once. */}
    {data.history.length!==1&&<section>
     <SectionHeading title="每日統計"/>
     {data.history.length?<StatsTable rows={data.history}/>:<p className="text-sm text-zinc-500">本站尚未儲存這部影片的每日統計。</p>}
    </section>}
    <section><SectionHeading title="影片說明"/>{v.description?<Description text={v.description}/>:<p className="text-sm text-zinc-500">來源尚未提供影片說明。</p>}</section>
   </div>
   <div className="min-w-0">
    <VideoTagEvidence videoId={v.id}/>
   </div>
  </div>
  <ReportMethod path={path} description={description} meta={meta} notes={observedPoints(views).length===1?[SINGLE_OBSERVATION_NOTE]:[]}/>
 </>;
}
