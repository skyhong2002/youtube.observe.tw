import Link from 'next/link';
import {Fragment,type ReactNode} from 'react';
import type {LiveRow} from '@/lib/api';
import {clockTime,compact,count,dateTime,shortDateTime,taipeiCalendarDate,youtubeUrl} from '@/lib/format';
import {table} from '@/lib/table-styles';
import {ChannelAvatar} from './ChannelAvatar';
import {LivePreviewThumb} from './LivePreview';
import {LiveSortable,type LiveFact,type LiveSortColumn} from './LiveSortable';
import {RefreshControl} from './RefreshControl';
import {Empty} from './ReportUI';
import Sparkline,{DIRECTION_TEXT,seriesDirection} from './Sparkline';
import {VideoThumbnail} from './VideoThumbnail';

const COLUMNS:LiveSortColumn[]=[
    {key:'rank',label:'直播',className:table.leadHead,hint:'依最後觀測在線的原始名次'},
    {key:'current',label:'最後觀測在線',numeric:true,className:'number',hint:'下方為該筆觀測的台北時間'},
    {key:'todayPeak',label:'觀測日峰值',numeric:true,className:'number',hint:'最後在線、當日取樣與每日紀錄的最大值'},
    {key:'trend',label:'取樣增減率',numeric:true,className:'number',hint:'當日取樣日誌首筆到末筆的增減比例，末筆可能早於最後觀測'},
    {key:'channel',label:'頻道',text:true},
    {key:'tags',label:'頻道分類',text:true},
    {key:'start',label:'開播時間'},
    {key:'allTimePeak',label:'摘要峰值',numeric:true,className:'number',hint:'另一份直播摘要，更新時間不同；比較同一天請用觀測日峰值'},
];
const link='underline decoration-zinc-300 underline-offset-2 hover:text-brand-700 dark:decoration-zinc-600';
const quiet='text-xs text-zinc-600 dark:text-zinc-400';
/** YouTube's start time; the publication time stands in until YouTube reports one, and is labelled as such. */
const startOf=(row:LiveRow)=>row.startedAt??row.publishedAt;
const trendChange=(row:LiveRow)=>row.trend.length<2||!row.trend[0]!.value?null:(row.trend.at(-1)!.value-row.trend[0]!.value)/row.trend[0]!.value;
const peakLabel=(date:string)=>date?date.slice(5).replace('-','/')+' 當日':'日期未記錄';

/** Taipei date the day's peak belongs to. Just after midnight the last count can still be yesterday's,
 * so the peak takes the date of the evidence it came from: a sample, that last count, or the day's record. */
export function peakDate(row:LiveRow,asOf:string) {
    const sample=row.trend.find(point=>point.value===row.todayPeak);
    if(sample)return taipeiCalendarDate(sample.time);
    if(row.todayPeak===row.currentViewers)return taipeiCalendarDate(row.updatedAt);
    // A larger value can only come from the requested day's log, even outside the latest 24 samples.
    return taipeiCalendarDate(row.trend.at(-1)?.time ?? asOf);
}
/** The change from the first to the last sample; null with fewer than two samples or a zero start. */
export function sampleChange(row:Pick<LiveRow,'trend'>) {
    return row.trend.length<2?null:changeText(row.trend[0]!.value,row.trend.at(-1)!.value);
}
function changeText(start:number,end:number) {
    if(!start)return null;
    const change=(end-start)/start*100;
    return (change>0?'+':change<0?'−':'')+Math.abs(change).toFixed(1)+'%';
}
function SampleRange({row}:{row:LiveRow}) {
    if(!row.trend.length)return <>尚無當日取樣</>;
    const start=row.trend[0]!,end=row.trend.at(-1)!;
    if(row.trend.length===1)return <>{clockTime(start.time)} · {count(start.value)} 人（僅 1 筆）</>;
    const change=sampleChange(row);
    return <>{clockTime(start.time)}–{clockTime(end.time)} · {count(start.value)} → {count(end.value)} 人（{change && change+'，'}{row.trend.length} 筆）</>;
}
/** How the sample log's last reading trails the last observation. The two come from separate records,
 * so the gap is stated rather than joined; null when either time is unknown or the log is not behind. */
export function sampleGap(row:Pick<LiveRow,'trend'|'updatedAt'|'currentViewers'>) {
    const end=row.trend.at(-1);
    const minutes=end&&row.updatedAt?Math.floor((Date.parse(row.updatedAt)-Date.parse(end.time))/60000):NaN;
    return end&&minutes>=1?{minutes,difference:end.value-row.currentViewers}:null;
}
type Gap=NonNullable<ReturnType<typeof sampleGap>>;
const lagText=({minutes}:Gap)=>[minutes>=60&&Math.floor(minutes/60)+' 小時',minutes%60>0&&minutes%60+' 分'].filter(Boolean).join(' ');
const differenceText=({difference}:Gap)=>difference?(difference>0?'多 ':'少 ')+count(Math.abs(difference))+' 人':'人數相同';
const SampleNote=({row}:{row:LiveRow})=>{
    const gap=sampleGap(row),through=gap&&changeText(row.trend[0]!.value,row.currentViewers);
    return row.trend.length?<span className={'block '+quiet}>另一份取樣日誌{gap&&'，末筆比最後觀測早 '+lagText(gap)+'、'+differenceText(gap)}{through&&`；首筆到最後觀測為 ${through}`}。</span>:null;
};
const summaryPeakLower=(row:LiveRow)=>row.allTimePeak!=null&&row.todayPeak>row.allTimePeak;
const SummaryPeakNote=({row}:{row:LiveRow})=>summaryPeakLower(row)
    ?<span className={'block '+quiet}>摘要另行更新，低於觀測日峰值；比較同一天請用觀測日峰值。</span>:null;
const startLabel=(row:LiveRow)=>row.startedAt||!row.publishedAt?'開播時間':'發布時間';
const StartValue=({row}:{row:LiveRow})=><>{dateTime(startOf(row))}{!row.startedAt&&row.publishedAt&&'（開播時間尚未取得）'}</>;
const Trend=({row,className}:{row:LiveRow;className:string})=>row.trend.length
    ? <span className={'shrink-0 '+DIRECTION_TEXT[seriesDirection(row.trend.map(point=>point.value))]}><Sparkline values={row.trend.map(point=>point.value)} className={className}/></span>
    : null;
function Channel({row,className}:{row:LiveRow;className:string}) {
    const name=row.channelTitle||'頻道名稱尚未取得';
    return <Link className="flex min-h-6 min-w-0 items-center gap-1.5 hover:underline" href={`/channels/${row.channelId}`} title={row.channelTitle||undefined}>
        <ChannelAvatar avatar={row.channelAvatar} title={row.channelTitle} size={16}/><span className={className}>{name}</span>
    </Link>;
}
const Tags=({row,className=''}:{row:LiveRow;className?:string})=>row.tags.length
    ? <>{row.tags.map((tag,index)=><Fragment key={tag.id}>{index>0&&'、'}<Link className={className} href={`/live/current?tagid=${tag.id}`} prefetch={false}>{tag.name}</Link></Fragment>)}</>
    : row.otherTags
        ? <Link className={className} href={`/channels/${row.channelId}`} prefetch={false}>其他 {count(row.otherTags)} 項</Link>
        : <>—</>;
const Fact=({label,children}:{label:string;children:ReactNode})=><div className="grid grid-cols-[4.75rem_minmax(0,1fr)] gap-2">
    <dt className="text-zinc-600 dark:text-zinc-400">{label}</dt><dd className="m-0 tabular-nums">{children}</dd>
</div>;

function PhoneCard({row,rank,asOf}:{row:LiveRow;rank:number;asOf:string}) {
    const href=`/videos/${encodeURIComponent(row.id)}`;
    return <>
        <div className="flex min-w-0 gap-2.5">
            <Link className="relative block w-20 shrink-0 self-start overflow-hidden rounded-md" href={href} prefetch={false} tabIndex={-1} aria-hidden="true">
                <VideoThumbnail videoId={row.id} width={80} height={45}/>
                <span className="absolute left-0.5 top-0.5 rounded bg-brand-600 px-1 text-xs font-semibold leading-4 text-white">{String(rank).padStart(2,'0')}</span>
            </Link>
            <div className="min-w-0 flex-1">
                <span className="sr-only">原始排名 {rank}</span>
                <Link className="block min-h-6 text-[15px] font-medium leading-snug hover:underline [overflow-wrap:anywhere]" href={href} prefetch={false}>{row.title||'直播標題尚未取得'}</Link>
                <div className={quiet}><Channel row={row} className="block truncate"/></div>
            </div>
        </div>
        <dl className="mt-2 grid grid-cols-2 gap-3 tabular-nums">
            <div>
                <dt className={quiet}>最後觀測在線</dt>
                <dd className="m-0"><strong className="text-2xl font-semibold leading-7 text-zinc-950 dark:text-zinc-50">{count(row.currentViewers)}</strong> <span className="text-xs">人</span></dd>
                <dd className={'m-0 '+quiet}>{row.updatedAt?<time dateTime={row.updatedAt}>{shortDateTime(row.updatedAt)}</time>:'觀測時間未記錄'}</dd>
            </div>
            <div className="border-l border-zinc-200 pl-3 dark:border-zinc-800">
                <dt className={quiet}>觀測日峰值</dt>
                <dd className="m-0"><span className="text-xl font-medium leading-7">{count(row.todayPeak)}</span> <span className="text-xs">人</span></dd>
                <dd className={'m-0 '+quiet}>{peakLabel(peakDate(row,asOf))}{row.partialLogEvidence&&' · 部分取樣'}</dd>
            </div>
        </dl>
    </>;
}
/** Everything the closed phone card leaves out, keyed by column so a chosen sort is not repeated here. */
const phoneFacts=(row:LiveRow):LiveFact[]=>[
    {key:'trend',name:'取樣',content:<Fact label="最近取樣"><SampleRange row={row}/><SampleNote row={row}/></Fact>},
    {key:'allTimePeak',name:'摘要峰值',content:<Fact label="摘要峰值">{count(row.allTimePeak)}{row.allTimePeak!=null&&' 人'}<SummaryPeakNote row={row}/></Fact>},
    {key:'observed',content:<Fact label="觀測時間">{dateTime(row.updatedAt)}{row.updatedAt&&'（台北時間）'}</Fact>},
    {key:'start',content:<Fact label={startLabel(row)}><StartValue row={row}/></Fact>},
    {key:'tags',content:<Fact label="頻道分類"><Tags row={row} className={link}/></Fact>},
];
function PhoneLinks({row}:{row:LiveRow}) {
    const source=youtubeUrl(row.youtubeUrl);
    return <p className="m-0 mt-1 flex flex-wrap gap-x-4 text-[13px]">
        <Link className={'inline-flex min-h-10 items-center text-brand-700 dark:text-brand-400 '+link} href={`/live/videos/${encodeURIComponent(row.id)}/trend`} prefetch={false}>單支直播趨勢 →</Link>
        {source && <a className={'inline-flex min-h-10 items-center text-brand-700 dark:text-brand-400 '+link} href={source} target="_blank" rel="noopener noreferrer">YouTube 原始來源 ↗</a>}
    </p>;
}
/** The sample log in its own column: the change the column sorts by, then its span and lag on demand. */
function DesktopSamples({row}:{row:LiveRow}) {
    if(!row.trend.length)return <>—</>;
    const start=row.trend[0]!,end=row.trend.at(-1)!,gap=sampleGap(row),single=row.trend.length===1;
    const through=gap&&changeText(start.value,row.currentViewers);
    // The date joins only when the last count is from another day.
    const lastClock=row.updatedAt&&(taipeiCalendarDate(row.updatedAt)===taipeiCalendarDate(end.time)?clockTime(row.updatedAt):shortDateTime(row.updatedAt));
    return <>
        <span className="inline-flex items-center justify-end gap-1.5" title={`台北時間 ${clockTime(start.time)}–${clockTime(end.time)} 共 ${row.trend.length} 筆取樣：${count(start.value)} → ${count(end.value)} 人${gap?`；末筆比最後觀測早 ${lagText(gap)}、${differenceText(gap)}`:''}`}><Trend row={row} className="h-4 w-8"/>
            <span className="text-base font-medium tabular-nums">{sampleChange(row)??(single?'僅 1 筆':'無法計算')}</span></span>
        <details className="group/samples">
            <summary className={'flex min-h-6 cursor-pointer list-none items-center justify-end gap-1 leading-4 tabular-nums [&::-webkit-details-marker]:hidden '+quiet}>
                <span><span className="block">{clockTime(start.time)}{!single&&'–'+clockTime(end.time)}</span>{gap&&<span className="block">不含最後觀測</span>}</span><span className="sr-only">，查看取樣人數{through&&'與算到最後觀測的比例'}</span><span aria-hidden="true" className="group-open/samples:rotate-180">▾</span></summary>
            <small className={'block leading-4 tabular-nums '+quiet}><span className="block">{count(start.value)}{!single&&' → '+count(end.value)} 人 · {row.trend.length} 筆</span>
                {through&&<span className="block">算到 {lastClock} 為 {through}</span>}
                {gap&&<><span className="block">末筆較最後觀測早 {lagText(gap)}</span><span className="block">{differenceText(gap)}</span></>}</small>
        </details>
    </>;
}
function DesktopCells({row,rank,asOf}:{row:LiveRow;rank:number;asOf:string}) {
    const start=startOf(row);
    return <>
        <td className={table.lead}>
            <div className={`${table.leadBox} flex items-center gap-2`}>
                <span className={`${table.leadWide} shrink-0 ${quiet} tabular-nums`}>{String(rank).padStart(2,'0')}</span>
                <span className={`${table.leadExtra} shrink-0`}><LivePreviewThumb videoId={row.id} title={row.title||row.channelTitle||row.id}/></span>
                <Link className="line-clamp-2 w-58 min-w-0 max-w-full whitespace-normal font-medium leading-5 [overflow-wrap:anywhere] hover:underline"
                    title={[row.channelTitle,row.title].filter(Boolean).join(' · ')||undefined} href={`/videos/${encodeURIComponent(row.id)}`}>{row.title||'直播標題尚未取得'}</Link>
            </div>
        </td>
        <td className="number"><strong>{count(row.currentViewers)}</strong>
            <small className={'block '+quiet}>{row.updatedAt?<time dateTime={row.updatedAt} title={dateTime(row.updatedAt)}>{shortDateTime(row.updatedAt)}</time>:'時間未記錄'}</small></td>
        <td className="number"><b className="text-base font-medium">{count(row.todayPeak)}</b>
            <small className={'block '+quiet}>{peakLabel(peakDate(row,asOf))}{row.partialLogEvidence&&' · 部分取樣'}</small></td>
        <td className="number"><DesktopSamples row={row}/></td>
        <td><Channel row={row} className={table.clip.replace('max-w-xs','max-w-32')}/></td>
        <td>{row.tags.length ? <span className={'line-clamp-2 w-24 whitespace-normal leading-5 [overflow-wrap:anywhere] '+quiet} title={row.tags.map(tag=>tag.name).join('、')}><Tags row={row} className="hover:underline"/></span> : <small className={quiet}><Tags row={row} className="hover:underline"/></small>}</td>
        <td><small><time dateTime={start??undefined} title={dateTime(start)}>{shortDateTime(start)}</time>{!row.startedAt&&row.publishedAt&&<span className={'block '+quiet}>發布時間</span>}</small></td>
        <td className="number"><small className={quiet}>{count(row.allTimePeak)}</small>
            {summaryPeakLower(row)&&<small className={'block '+quiet} title="摘要另行更新，低於觀測日峰值；比較同一天請用觀測日峰值">另次更新<span className="sr-only">，低於日峰值</span></small>}</td>
    </>;
}

/** Latest live observations. The count to cite, its time and the same-day peak lead every row; on phones,
 * samples, the separately refreshed summary peak and sources open on demand, or surface when they are the sort. */
export function LiveCurrent({rows,offset=0,total,complete,asOf,updatedAt=null,empty}:{rows:LiveRow[];offset?:number;total:number|null;complete?:string;asOf:string;/** Newest observation listed. */updatedAt?:string|null;empty?:ReactNode}) {
    return <>
        <div className="mb-1 flex flex-wrap items-center gap-x-2 sm:mb-3">
            <details className="group/sum min-w-0 text-[13px] text-zinc-700 open:basis-full sm:text-sm dark:text-zinc-300">
                <summary className="flex min-h-10 cursor-pointer list-none items-center gap-1 [&::-webkit-details-marker]:hidden">
                    <span>
                        <strong className="font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">{count(total)}</strong> 場<span className="max-sm:sr-only">直播觀測</span> · <span className="max-sm:sr-only">所列直播最後觀測</span><span className="sm:hidden">未去重</span>合計 <strong className="font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">{compact(rows.reduce((sum,row)=>sum+row.currentViewers,0))}</strong> 人{total!==rows.length&&<span>（列出 {count(rows.length)} 場）</span>}<span className="text-xs max-sm:hidden">（同一觀眾可能重複計入）</span>
                    </span>
                    <span className="sr-only">，查看數字說明</span><span aria-hidden="true" className="shrink-0 group-open/sum:rotate-180">▾</span>
                </summary>
                <dl className="mb-2 space-y-1.5 rounded-lg bg-zinc-50 p-3 text-[13px] leading-normal dark:bg-zinc-900">
                    <Fact label="合計">只加總目前列出的 {count(rows.length)} 場，同一觀眾可能重複計入。</Fact>
                    <Fact label="觀測日峰值">最後在線、當日取樣與每日紀錄的最大值。比較同一天請用這一欄。</Fact>
                    <Fact label="取樣增減率">當日取樣日誌首筆到末筆的增減比例。末筆較早時，明細列出與最後觀測相差的時間和人數。</Fact>
                    <Fact label="摘要峰值">來自另一份直播摘要，更新時間不同，可能較低。</Fact>
                </dl>
            </details>
            <RefreshControl observed={rows.length?{stamp:updatedAt,requestedAt:asOf}:undefined}/>
        </div>
        <noscript><p className="mb-2 text-[13px]">未啟用 JavaScript：依最後觀測在線由高到低排列，無法換排序或自動檢查。<a className="underline" href="">重新載入</a></p></noscript>
        {rows.length ? <LiveSortable columns={COLUMNS} complete={complete} rowClassName={table.row} tableClassName={`${table.nowrap} w-full [&_td]:py-1.5 [&_td]:align-middle`} rows={rows.map((row,index)=>{
            const rank=offset+index+1,start=startOf(row);
            return {
                key:row.id,
                values:{rank,current:row.currentViewers,todayPeak:row.todayPeak,trend:trendChange(row),allTimePeak:row.allTimePeak,channel:row.channelTitle||null,tags:row.tags.map(tag=>tag.name).join('、')||null,start:start?Date.parse(start):null},
                card:<PhoneCard row={row} rank={rank} asOf={asOf}/>,
                evidence:{
                    trend:<>取樣增減率 <strong>{sampleChange(row)??'無法計算'}</strong><br/><SampleRange row={row}/><SampleNote row={row}/></>,
                    allTimePeak:<>摘要峰值 <strong>{count(row.allTimePeak)}</strong>{row.allTimePeak!=null&&' 人'}<SummaryPeakNote row={row}/></>,
                    tags:<>頻道分類 <Tags row={row} className={link}/></>,
                    start:<>{startLabel(row)} <StartValue row={row}/></>,
                },
                detail:{
                    chart:<Trend row={row} className="h-5 w-16"/>,
                    facts:phoneFacts(row),
                    links:<PhoneLinks row={row}/>,
                },
                cells:<DesktopCells row={row} rank={rank} asOf={asOf}/>,
            };
        })}/> : !offset && (empty ?? <Empty title="目前沒有符合條件的直播觀測" description="直播名單依最近取得的資料顯示；沒有觀測結果不代表 YouTube 上沒有直播。"/>)}
    </>;
}
