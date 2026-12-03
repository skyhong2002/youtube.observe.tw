import {DataNotice, Empty, Heading} from './ReportUI';
import type {ReportMeta, UpcomingLiveData} from '@/lib/api';
import {dateTime} from '@/lib/format';
import {LiveStreamNavigation} from './LiveStreamNavigation';

export function UpcomingLive({data, meta}: {data: UpcomingLiveData; meta: ReportMeta}) {
    return (
        <>
            <Heading title="直播預告" meta={meta} method={false} />
            <LiveStreamNavigation current="upcoming" />
            <DataNotice meta={meta} />
            <p className="mb-4 text-sm text-zinc-700 dark:text-zinc-300">
                列出觀測頻道未來七天內已排定的直播，時間以台灣時間顯示。開播時間可能調整，請以 YouTube 為準。
            </p>
            {data.rows.length === 0 ? (
                <Empty title="未來七天尚無已收錄的直播預告" description="可切換至即時直播，查看目前正在觀測的直播。" />
            ) : (
                <ul role="list" className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900">
                    {data.rows.map(row => (
                        <li key={row.id} className="grid gap-2 px-4 py-3 sm:grid-cols-[12rem_minmax(0,1fr)] sm:gap-4">
                            <time dateTime={row.scheduledAt} className="text-sm font-medium tabular-nums text-zinc-700 dark:text-zinc-300 sm:pt-2">{dateTime(row.scheduledAt)}</time>
                            <div className="min-w-0">
                                <a href={`https://www.youtube.com/watch?v=${encodeURIComponent(row.id)}`} className="inline-flex min-h-11 items-center gap-2 rounded-sm font-semibold text-brand-800 underline decoration-brand-300 underline-offset-4 hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 dark:text-brand-200 dark:decoration-brand-700 dark:focus-visible:outline-brand-400">
                                    <span className="[overflow-wrap:anywhere]">{row.title}<span className="sr-only">（在 YouTube 查看直播預告）</span></span>
                                    <span className="shrink-0" aria-hidden="true">↗</span>
                                </a>
                                <p className="text-sm text-zinc-700 [overflow-wrap:anywhere] dark:text-zinc-300">{row.channelTitle}</p>
                            </div>
                        </li>
                    ))}
                </ul>
            )}
            {data.hasMore && <p className="mt-3 text-sm text-zinc-700 dark:text-zinc-300">目前列出最早開播的 {data.rows.length} 場預告。</p>}
        </>
    );
}
