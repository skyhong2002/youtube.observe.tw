import {DataNotice, Empty, Heading, Tabs} from './ReportUI';
import type {ReportMeta, UpcomingLiveData} from '@/lib/api';
import {UpcomingTable} from './DataViews';
import {familyTabs} from '@/lib/report-navigation';

export function UpcomingLive({data, meta}: {data: UpcomingLiveData; meta: ReportMeta}) {
    return (
        <>
            <Heading title="直播預告" meta={meta} method={false} />
            <DataNotice meta={meta} />
            <Tabs items={familyTabs("/live/upcoming")} active="/live/upcoming" />
            <p className="mb-4 text-sm text-zinc-700 dark:text-zinc-300">
                列出觀測頻道未來七天內已排定的直播，時間以台灣時間顯示。開播時間可能調整，請以 YouTube 為準。
            </p>
            {data.rows.length === 0 ? (
                <Empty title="未來七天尚無已收錄的直播預告" description="可切換至即時直播，查看目前正在觀測的直播。" />
            ) : (
                <UpcomingTable rows={data.rows} />
            )}
            {data.hasMore && <p className="mt-3 text-sm text-zinc-700 dark:text-zinc-300">目前列出最早開播的 {data.rows.length} 場預告。</p>}
        </>
    );
}
