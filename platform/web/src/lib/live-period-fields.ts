import type {Search} from './api';
import type {ReportData} from './report-contract';
import {first} from './format';

export type PeriodChoice='day'|'range'|'recent'|'year';
const day=(value:unknown):value is string=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value);
/** The dates a report actually read, with their count and how they were chosen. Falls back to the submitted wording. */
export function appliedPeriod(model:{description:string;basis:string},range?:{from?:unknown;to?:unknown}){
    if(!day(range?.from)||!day(range?.to)||range.from>range.to)return model.description;
    const {from,to}=range;
    if(from===to&&model.description===from)return from;
    const days=(Date.parse(to)-Date.parse(from))/86400000+1;
    return [`${from===to?from:`${from} 至 ${to}`}（共 ${days} 日）`,model.basis].filter(Boolean).join(' · ');
}
export function periodModel(path:string, fields:NonNullable<ReportData['filters']>,search:Search) {
    const values = Object.fromEntries(fields.map(f=>[f.key,f.value]));
    const aggregate = ['/live/hours','/live/channels','/live/trends/daily'].includes(path);
    const continuous = path==='/live/continuous';
    const daily = path==='/live/trends/daily';
    const calendar = /^(?:\/live\/(?:days|periods)|\/tags(?:\/\d+)?\/live\/videos)$/.test(path);
    if ((!aggregate && !continuous && !calendar) || !('from' in values && 'to' in values)) return null;
    // Continuous reports accept date as an alias for to. Only submit one endpoint.
    const date=continuous?'':values.date || '', from=values.from || '', to=values.to || (continuous?values.date:'') || '';
    const days=values.days || first(search.days) || (calendar?'1':'7');
    const offset = (continuous||path==='/live/hours') ? values.today || '0' : undefined;
    const choices:PeriodChoice[]=['range','recent'];
    if (calendar || path==='/live/channels') choices.unshift('day');
    if (daily) choices.push('year');
    const mode:PeriodChoice = daily && from==='year'?'year': date && (!from || path==='/live/channels')?'day':from?'range':'recent';
    const end = to || (calendar?'今天':'最近來源日');
    const shifted = offset && offset!=='0' && !(continuous && to) ? end+' 往前 '+offset+' 日' : end;
    const description = mode==='day'?date : mode==='year'?end+' 所在年度起至該日'
        : mode==='range'?from+' 至 '+(continuous?shifted:end)
        : shifted+' 結束 · 共 '+(Number(days)+(aggregate?1:0))+' 日（含首尾）';
    return {choices,mode,date,from:from==='year'?'':from,to,days,offset,aggregate,continuous,calendar,
        // How the dates were reached, for beside the dates themselves; nothing when both were typed in.
        basis:mode==='year'?'年初至結束日':mode==='day'||to&&mode!=='recent'?'':to&&shifted===end?'起日由迄日往前推算'
            // Only a continuous report shifts the end of a range that has its own start.
            :'迄日為'+(to?' '+shifted:(mode==='range'&&!continuous?end:shifted).replace(' ','')),
        max:aggregate?(path==='/live/hours'?(search.window?89:31):366):90, description,
        keys:['from','to','days',...('date' in values?['date']:[]),...(offset!==undefined?['today']:[])]};
}
