import Link from 'next/link';
import type {ChannelRow, LiveRow, TagRow} from '../lib/api';
import {compact, count, taipeiCalendarDate} from '../lib/format';

const link='font-medium text-brand-700 underline decoration-current/30 underline-offset-4 hover:decoration-current dark:text-brand-400';

export function CategorySummary({category}: {category?: TagRow}) {
    if (!category || category.channels < 2 || !Number.isFinite(category.median)) return null;
    return <p className="mb-5 -mt-3 text-center text-sm leading-6 text-zinc-700 wrap-anywhere dark:text-zinc-300">
        <Link className={link+' underline!'} href={`/tags/${category.id}/channels`}>{category.name}</Link>分類有 {count(category.channels)} 個頻道近七日觀看增量達 10 次以上，合計增加 {compact(category.weeklyViews)} 次觀看，單一頻道的增量中位數為 {count(category.median)} 次。
    </p>;
}

export function ChannelSummary({rows}: {rows: Pick<ChannelRow,'title'|'weeklyViews'|'id'>[]}) {
    const [first,second]=rows;
    if (!first?.title || !second?.title || first.weeklyViews == null || second.weeklyViews == null) return null;
    const gap=first.weeklyViews-second.weeklyViews;
    if (!Number.isSafeInteger(gap) || gap<0) return null;
    return <>近七日觀看增量排名前二的 <Link className={link} href={`/channels/${first.id}`}>{first.title}</Link> 與 <Link className={link} href={`/channels/${second.id}`}>{second.title}</Link>{gap===0?' 並列第一。':` 相差 ${count(gap)} 次。`}</>;
}

export function LiveSummary({stream,asOf}: {asOf:string;stream?: Pick<LiveRow,'updatedAt'|'id'|'channelTitle'|'currentViewers'|'todayPeak'|'partialLogEvidence'>}) {
    if (!stream?.channelTitle || stream.partialLogEvidence || stream.todayPeak <= 0 || stream.currentViewers < 0) return null;
    // The live API only includes peak logs for the requested Taipei day.
    const day=taipeiCalendarDate(asOf);
    if (!day || taipeiCalendarDate(stream.updatedAt)!==day) return null;
    const gap=stream.todayPeak-stream.currentViewers;
    if (!Number.isSafeInteger(gap) || gap<0) return null;
    return <><Link className={link} href={`/videos/${stream.id}`}>{stream.channelTitle} 這場直播</Link> 在最後一次觀測時有 {count(stream.currentViewers)} 人在線，{gap===0?'達到觀測日峰值。':`比觀測日峰值少 ${count(gap)} 人。`}</>;
}
