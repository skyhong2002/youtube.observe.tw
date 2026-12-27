import {DataNotice, Heading, Tabs} from './ReportUI';
import {UpcomingEmpty} from './EmptyRecovery';
import {dateTime} from '@/lib/format';
import type {ReportMeta, UpcomingLiveData} from '@/lib/api';
import {UpcomingTable} from './DataViews';
import {familyTabs} from '@/lib/report-navigation';

export function UpcomingLive({data, meta}: {data: UpcomingLiveData; meta: ReportMeta}) {
    return (
        <>
            {/* Only listed rows carry an update time. Without one, say when the list was queried and nothing more. */}
            <Heading title="直播預告" meta={meta} method={false}
                lead={meta.updatedAt ? undefined : `查詢時間 ${dateTime(meta.requestedAt)}（台北時間）`} />
            <DataNotice meta={meta} />
            <Tabs items={familyTabs("/live/upcoming")} active="/live/upcoming" />
            <p className="mb-4 text-sm text-zinc-700 dark:text-zinc-300">
                列出觀測頻道未來七天內已排定的直播，時間以台灣時間顯示。開播時間可能調整，請以 YouTube 為準。
            </p>
            {data.rows.length === 0 ? (
                <UpcomingEmpty />
            ) : (
                <UpcomingTable rows={data.rows} />
            )}
            {data.hasMore && <p className="mt-3 text-sm text-zinc-700 dark:text-zinc-300">目前列出最早開播的 {data.rows.length} 場預告。</p>}
        </>
    );
}
