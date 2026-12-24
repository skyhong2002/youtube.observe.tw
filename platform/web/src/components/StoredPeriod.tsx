import Link from 'next/link';
import type {ReportData} from '@/lib/report-contract';
import {storedPeriod} from '@/lib/stored-period';
import {reportStyle as ui} from '@/lib/report-styles';

/** What is stored at all for a report without a value: where the records lie, or that there are none to look for. */
export function StoredPeriod({dates,from,to,href,checked=false}:{
    dates:ReportData['storedDates'];from:string;to:string;href:(from:string,to:string)=>string;
    /** Another period was already read and has values, so its own link leads. */
    checked?:boolean;
}){
    const stored=storedPeriod(dates,from,to);
    if(!stored)return null;
    if(stored==='none')return <p className="font-medium">這個條件目前沒有任何已存紀錄，改查其他日期也不會有資料。</p>;
    return <div className="space-y-2">
        <p className="font-medium">已存紀錄從 {stored.first} 到 {stored.last}{stored.inside?'，所選期間在範圍內，但沒有可用的數值':''}。</p>
        {!stored.inside&&!checked&&<Link className={ui.primary+' max-w-full flex-wrap gap-x-2'} href={href(stored.from,stored.to)} prefetch={false}>
            <span>改看最近有紀錄的期間</span><span>{stored.from===stored.to?stored.to:`${stored.from} 至 ${stored.to}`}</span>
        </Link>}
    </div>;
}
