import {defaultWindow} from "@/components/people/default-window";
import Link from "next/link";
import {api, rejectMalformedPayload, type Search} from "@/lib/api";
import {queryString} from "@/lib/query-string";
import {Unavailable} from "@/components/ReportUI";
import type {ChannelComparison} from "../../../../shared/people";
import {ChannelComparisonView} from "./ChannelComparisonView";

export async function ChannelComparisonBoard({search}: {search: Search}) {
    const result = await api<ChannelComparison>("ai/channel-comparison", {date: search.date, days: search.days});
    if (!result.ok) return result.status === 422
        ? <p>資料量超過分析上限，請縮短期間。<Link className="underline" prefetch={false} href={"/ai/aspects"+queryString({...search, days:"7", offset:undefined})}>查看 7 天</Link></p>
        : <Unavailable status={result.status} title="頻道報導比較"/>;
    const {data} = result.response;
    if (!data?.coverage || !Array.isArray(data.channels)) {
        rejectMalformedPayload();
        return <Unavailable status={502} title="頻道報導比較"/>;
    }
    const view=await defaultWindow(api,"ai/channel-comparison",search,result.response);
    return <ChannelComparisonView {...view}/>;
}
