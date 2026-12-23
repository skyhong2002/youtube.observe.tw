import type {AiDaysData, ApiResponse, Search} from '@/lib/api';
import {mayorDay as shift} from '../mayor-dates';
import type {PeopleCoverage, ChannelInsights, ChannelComparison, PeopleReport, PersonReport} from '../../../../shared/people';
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
    let expired=false;
    const load=async()=>{
        let date:string|undefined;
        if(channel!==undefined){
            date=(await channelDate(read,channel))?.date;
        }else{
            const daily=await read<AiDaysData>('ai/days',{},{optional:true});
            if(daily.ok && ['daily-cache','channel-summaries'].includes(daily.response.data.source))
                date=daily.response.data.date??undefined;
        }
        if(expired || !date || shift(date,0)!==date || date>=c.from) return;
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
    };
    let timer:ReturnType<typeof setTimeout>|undefined;
    try{
        const result=await Promise.race([load(),new Promise<null>(resolve=>{timer=setTimeout(resolve,budget,null);})]);
        if(result)return result;
    }catch{
        // The primary empty report remains available on any secondary failure.
    }finally{expired=true;clearTimeout(timer);}
    initial.window.checked=reference;
    return initial;
}
