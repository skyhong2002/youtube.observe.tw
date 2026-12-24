import type {ReportData} from './report-contract';
const DAY=86400000,shift=(date:string,days:number)=>new Date(Date.parse(date)+days*DAY).toISOString().slice(0,10);

/** Where the stored records of an empty report lie. `none`: nothing is stored under these conditions, so other dates
 * cannot help. Otherwise a period as long as the one shown that ends on the last record, never starting before the first.
 * `inside`: the last record lies in the shown period itself, so that link would only repeat the miss. */
export function storedPeriod(dates:ReportData['storedDates'],from:string,to:string){
    if(!dates)return;
    const {from:first,to:last}=dates;
    if(!first||!last)return 'none' as const;
    const start=shift(last,-Math.max(0,Math.round((Date.parse(to)-Date.parse(from))/DAY)));
    return {first,last,from:start<first?first:start,to:last,inside:last>=from&&last<=to};
}
