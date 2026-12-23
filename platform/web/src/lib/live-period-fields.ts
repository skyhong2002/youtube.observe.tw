import type {Search} from './api';
import type {ReportData} from './report-contract';
import {first} from './format';

export type PeriodChoice='day'|'range'|'recent'|'year';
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
        : shifted+' 結束 · '+(aggregate?'往前 '+days+' 日，含結束日共 ':'共 ')+(Number(days)+(aggregate?1:0))+' 日';
    return {choices,mode,date,from:from==='year'?'':from,to,days,offset,aggregate,continuous,calendar,
        max:aggregate?(path==='/live/hours'?31:366):90, description,
        keys:['from','to','days',...('date' in values?['date']:[]),...(offset!==undefined?['today']:[])]};
}
