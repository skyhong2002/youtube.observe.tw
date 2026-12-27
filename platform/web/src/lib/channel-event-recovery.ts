import type {Search} from './api';
import {safeReportHref, type ReportData} from './report-contract';
import {isDay} from './ai-date-evidence';

/** An incomplete share link is a hint, never permission to substitute a different event. */
export function channelEventDay(path:string, search:Search) {
    if (!/^\/channels\/\d+\/ai\/days$/.test(path) || search.event===undefined || !isDay(search.date)) return null;
    return {date:search.date,href:path+'?date='+search.date};
}

/** Show a title only after matching it to a public row on the requested day and channel.
 * Use the report's own citation link, including the item number and source id. */
export function matchingEvents(path:string, search:Search, rows:ReportData['rows']) {
    const day=channelEventDay(path, search);
    if (!day || typeof search.event!=='string' || !search.event.trim()) return [];
    return rows.flatMap(row=>{
        const cell=row.title;
        if (row.date!==day.date || !cell || typeof cell!=='object' || cell.value!==search.event) return [];
        const href=safeReportHref(cell.href);
        if(!href?.startsWith(path+'?'))return [];
        const params=new URLSearchParams(href.slice(path.length+1));
        const source=params.get('pk'),item=params.get('item');
        if (!source || !/^[1-9]\d*$/.test(source) || !item || !/^\d+$/.test(item) || params.get('event')!==cell.value) return [];
        return [{href,source,item,title:cell.value}];
    });
}
