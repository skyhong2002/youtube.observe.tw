import type {AiDaysData, ApiResponse, Search} from '@/lib/api';
import {mayorDay as shift} from '../mayor-dates';
import type {PeopleCoverage, ChannelInsights, ChannelComparison, PeopleReport, PersonReport} from '../../../../shared/people';
import type {ReportData} from '@/lib/report-contract';
import {dailyDate, type AiDateEvidence} from '@/lib/ai-date-evidence';
import {PAGE_SIZE, cellText} from '@/lib/ai-hours-board';
import {rangeDays} from '@/lib/ai-periods-board';
import {channelDate, RECOVERY_BUDGET_MS, type ReadApi, type Recovery} from './observation-recovery';

type Report = PeopleReport | PersonReport | ChannelInsights | ChannelComparison;
export type DefaultWindow = {original?:PeopleCoverage; checked?:Recovery|null};

function hasRows(report:Report) {
    if ('name' in report) return report.events>0 && report.total>0 && Array.isArray(report.timeline) &&
        report.timeline.length>0 && Array.isArray(report.media) && Array.isArray(report.trend);
    if ('channels' in report) return Array.isArray(report.channels) && report.channels.length>0;
    if ('channelId' in report) return report.events>0 && report.tones &&
        [report.timeline,report.ranking,report.trend,report.angles,report.camps,report.categories].every(Array.isArray);
    return Array.isArray(report.ranking) && report.ranking.length>0;
}

/** Runs the secondary reads under one deadline. `live` turns false once it has passed. */
async function within<R>(budget:number, load:(live:()=>boolean)=>Promise<R|undefined>) {
    let expired=false;
    let timer:ReturnType<typeof setTimeout>|undefined;
    try{
        return await Promise.race([load(()=>!expired),new Promise<undefined>(resolve=>{timer=setTimeout(resolve,budget,undefined);})]);
    }catch{
        // The primary empty report remains available on any secondary failure.
    }finally{expired=true;clearTimeout(timer);}
}

// Never change a submitted window, an empty filtered result or a withheld
// analysis. For a bare landing page verify the entire alternative window in
// the same report. Both secondary reads share the existing recovery deadline.
export async function defaultWindow<T extends Report>(read:ReadApi, path:string, search:Search,
    current:ApiResponse<T>, budget=RECOVERY_BUDGET_MS) {
    const initial={...current,search,window:{} as DefaultWindow};
    const c=current.data.coverage;
    if (Object.keys(search).length || c.observedDays!==0 || c.withheldSources!==0 || c.sources!==0 ||
        ('name' in current.data && (current.data.events!==0 || current.data.total!==0)) ||
        c.days!==7 || shift(c.to,-6)!==c.from || hasRows(current.data)) return initial;

    const channel='channelId' in current.data ? current.data.channelId : undefined;
    let reference:Recovery|null=null;
    const result=await within(budget,async live=>{
        let date:string|undefined;
        if(channel!==undefined){
            date=(await channelDate(read,channel))?.date;
        }else{
            const daily=await read<AiDaysData>('ai/days',{},{optional:true});
            if(daily.ok && ['daily-cache','channel-summaries'].includes(daily.response.data.source))
                date=daily.response.data.date??undefined;
        }
        if(!live() || !date || shift(date,0)!==date || date>=c.from) return;
        reference={status:'reference',date};
        const query={date,days:String(c.days)};
        const found=await read<T>(path,query,{optional:true});
        if(!found.ok)return;
        const {data,meta}=found.response, next=data.coverage;
        if(!meta || meta.dataset!==current.meta.dataset || !next ||
            ('name' in data)!==('name' in current.data) ||
            ('name' in current.data && (!('name' in data) || data.name!==current.data.name || data.offset!==0)) ||
            ('channels' in data)!==('channels' in current.data) || ('channelId' in data)!==('channelId' in current.data) ||
            next.to!==date || next.days!==c.days || next.from!==shift(date,1-c.days) ||
            !Number.isInteger(next.observedDays) || next.observedDays<1 || next.observedDays>c.days ||
            (channel!==undefined && (!('channelId' in data) || data.channelId!==channel)) || !hasRows(data))return;
        return {data,meta,search:query,window:{original:c} as DefaultWindow};
    });
    if(result)return result;
    initial.window.checked=reference;
    return initial;
}

export type DefaultPeriod = {original?:{from:string;to:string;days:number}; checked?:AiDateEvidence|null};

/** The same rule for /ai/periods: only a bare landing page whose whole default period has no stored
 * daily topics switches, and only to rows the period report itself returned for the same length.
 * `checked` is what a failed attempt did establish, so the empty state does not read it all again. */
export async function defaultPeriod(read:ReadApi, path:string, search:Search,
    current:ApiResponse<ReportData>, budget=RECOVERY_BUDGET_MS) {
    const initial={...current,search,window:{} as DefaultPeriod};
    const {data,meta}=current;
    const value=(report:ReportData,key:string)=>report.filters?.find(field=>field.key===key)?.value;
    const from=value(data,'from'),to=value(data,'to'),days=rangeDays(from??'',to??'');
    if (Object.keys(search).length || data.total!==0 || data.rows.length || meta.coverage?.sourceRows!==0 ||
        !from || !to || !days || shift(to,1-days)!==from || value(data,'month')) return initial;

    let checked:AiDateEvidence|null=null;
    const result=await within(budget,async live=>{
        const daily=await dailyDate(read,'all');
        if(!live() || !daily) return;
        checked=daily;
        if(daily.date>=from && daily.date<=to) return;
        const query={from:shift(daily.date,1-days)!,to:daily.date};
        const found=await read<ReportData>(path,{...query,limit:String(PAGE_SIZE)},{optional:true});
        if(!found.ok)return;
        const next=found.response, {rows,total}=next.data;
        if(!next.meta || next.meta.dataset!==meta.dataset || next.data.offset!==0 ||
            value(next.data,'from')!==query.from || value(next.data,'to')!==query.to ||
            !Array.isArray(rows) || !rows.length || !Number.isSafeInteger(total) || total<rows.length ||
            !rows.every(row=>{const date=cellText(row?.date);return date>=query.from && date<=query.to && cellText(row.event);})) return;
        return {...next,search:query as Search,window:{original:{from,to,days}} as DefaultPeriod};
    });
    if(result)return result;
    initial.window.checked=checked;
    return initial;
}
