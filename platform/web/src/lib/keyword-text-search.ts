import {SEARCH_MAX_LENGTH} from '../../../shared/report-limits';
import type {Search} from './api';
import {first,taipeiCalendarDate} from './format';
import {queryString} from './query-string';

// Text search starts a new result set. A tag's ranking pool, cursor and offset
// cannot follow it. Retain publication windows and the shared video filters.
export function keywordTextSearch(keyword:string,search:Search,requestedAt:string){
    if(!keyword.trim()||keyword.length>SEARCH_MAX_LENGTH)return null;
    const filters:Search={...search,q:keyword};
    const days=first(search.days);
    if(days){
        // Only keyword pages support days. Translate to the same inclusive
        // Taipei calendar range, intersected with any explicit boundaries.
        const today=taipeiCalendarDate(requestedAt);
        if(!today||first(search.cursor)||!/^\d+$/.test(days)||Number(days)<1||Number(days)>90)return null;
        const start=new Date(Date.parse(today)-Number(days)*86400000).toISOString().slice(0,10);
        const from=first(search.from),to=first(search.to);
        filters.from=from&&from>start?from:start;
        filters.to=to&&to<today?to:today;
        if(filters.from>filters.to)return null;
    }
    return '/videos'+queryString(filters,['q','channelId','channelIds','tagid','or','not','min','from','to','since','until','hours','column','limit']);
}
