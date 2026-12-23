import type {Search, VideoCollection} from './api';
import {taipeiCalendarDate} from './format';
import {mayorDay as shift} from '../components/mayor-dates';
import {RECOVERY_BUDGET_MS, type ReadApi} from '../components/people/observation-recovery';

export const videoFilters = ['q','column','channelId','channelIds','tagid','or','not','min','from','to','hours','limit','since','until','rankingPool','days'];

// A single, bounded check around a short calendar query. Never reinterpret
// rolling hours, cursor pages or exact ranking evidence as calendar dates.
export function nearbyWindow(search: Search) {
    const {from,to}=search;
    if (typeof from!=='string' || typeof to!=='string' || from>to ||
        ['hours','days','since','until','rankingPool','cursor'].some(key=>search[key]) ||
        shift(from,0)!==from || shift(to,0)!==to || (Date.parse(to)-Date.parse(from))>6*86400000) return;
    const start=shift(from,-7), end=shift(to,7);
    if (start && end) return {start,end,from,to};
}

export async function nearbyVideos(read: ReadApi, apiPath: string, search: Search,
    window: NonNullable<ReturnType<typeof nearbyWindow>>, budget=RECOVERY_BUDGET_MS) {
    const {start,end,from,to}=window;
    const filters=Object.fromEntries(Object.entries(search).filter(([key])=>videoFilters.includes(key)));
    let timer:ReturnType<typeof setTimeout>|undefined;
    try {
        const result=await Promise.race([
            read<VideoCollection>(apiPath,{...filters,from:start,to:end,column:'publishedAt',limit:'50'},{optional:true}),
            new Promise<null>(resolve=>{timer=setTimeout(resolve,budget,null);}),
        ]);
        if (!result?.ok) return;
        const {rows,offset,hasNext,total}=result.response.data;
        if (!Array.isArray(rows) || offset!==0 || typeof hasNext!=='boolean' || (!hasNext && total!==null && rows.length!==total)) return;
        const counts=new Map<string,number>();
        for (const row of rows) {
            const date=taipeiCalendarDate(row.publishedAt);
            if (!date || shift(date,0)!==date || date<start || date>end || (date>=from && date<=to)) return;
            counts.set(date,(counts.get(date)??0)+1);
        }
        const distance=(d:string)=>Math.abs(Date.parse(d)-Date.parse(d<from?from:to));
        const date=[...counts.keys()].sort((a,b)=>distance(a)-distance(b) || b.localeCompare(a))[0];
        if (date) return {date,count:counts.get(date)!,partial:hasNext};
        if (!hasNext) return null;
    } catch {
        // A failed secondary read says nothing about matching publications.
    } finally { clearTimeout(timer); }
}
