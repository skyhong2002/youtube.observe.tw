import {shiftTrendDate} from '../../../shared/trend-settings';
import type {Search} from '@/lib/api';
import type {ReportData} from '@/lib/report-contract';
import {reportStyle as ui} from '@/lib/report-styles';
import {AppliedConditions} from './AppliedConditions';
import {FilterPicker} from './FilterPicker';
import {ReportFilterForm} from './ReportFilterForm';
import {appliedPeriod,periodModel} from '@/lib/live-period-fields';
import {LivePeriodFields} from './LivePeriodFields';

type Fields = NonNullable<ReportData['filters']>;
const taxonomy:Record<string,string> = {tagid:'分類全符合',or:'分類任一符合',not:'排除分類'};

const calendarDate = (value:unknown): value is string => typeof value==='string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

export function filterDates(text:string) {
    return text.split(/(\d{4}-\d{2}-\d{2})/).map((part,i)=>i%2?<span key={i} className="whitespace-nowrap">{part}</span>:part);
}

export function ExpandedFilters({path,search,filters,range,sharedRange}:{sharedRange?:boolean;path:string;search:Search;filters:Fields;range?:{from?:unknown;to?:unknown}}) {
    const known = new Set(filters.map(f => f.key));
    const period = periodModel(path,filters,search);
    const fields = filters.filter(f => !period?.keys.includes(f.key));
    const groupMetric = /^\/groups\/[^/]+\/(ranking|trends)$/.test(path);
    const channelTrend = /^\/channels\/\d+\/trends$/.test(path);
    const tagTrend = /^\/tags(?:\/\d+)?\/trends$/.test(path);
    const liveTags = path==='/live/tags';
    const dailyRanking = /^\/(?:tags(?:\/\d+)?|keywords\/[^/]+)\/days$/.test(path);
    let from = fields.find(f=>f.key==='from')?.value;
    let to = fields.find(f=>f.key==='to')?.value;
    const offset = fields.find(f=>f.key==='today')?.value || '0';
    const year = fields.some(f=>f.key==='days' && f.value==='year');
    const reordered = (groupMetric || tagTrend) && !year && from && to && from > to;
    if (reordered) [from,to] = [to,from];
    const applied = fields.filter(f=>f.value && !(f.key==='today' && f.value==='0' && f.type==='number')).map(f=>{
        const selection=f.options?.find(option=>option.value===f.value)?.label || f.value;
        if ((channelTrend || liveTags || ((groupMetric || tagTrend) && !year)) && from && to) {
            if (f.key==='from') {
                const first=groupMetric&&sharedRange&&from<to&&calendarDate(from)&&Number.isFinite(Date.parse(from))?shiftTrendDate(from,1):from;
                return first+' 至 '+to;
            }
            if (f.key==='to' || f.key==='all') return;
            if (f.key==='mode') return selection;
        }
        if (path==='/live/continuous' && f.key==='hours') return '持續超過 '+f.value+' 小時';
        if (liveTags && f.key==='limit') return '最多 '+f.value+' 筆';
        if ((liveTags || tagTrend) && f.key==='type') return selection;
        // 今年起 starts on 1 January whatever start date is also given, so that date is not listed as applied.
        if (tagTrend && year && f.key==='from') return;
        // A start after the default end is swapped with it; then the date typed in is still named.
        if (tagTrend && !to && f.key==='from' && range?.from===f.value) return;
        if (tagTrend && year && f.key==='to') return calendarDate(range?.to) ? undefined : '結束日 '+f.value;
        if (tagTrend && f.key==='today') return to ? undefined : '結束日往前 '+f.value+' 天';
        if (tagTrend && f.key==='days') {
            if (f.value==='year') return '從年初開始';
            if (from) return;
            // With only an explicit end, the API still derives the start from shifted today.
            if (to) return '起日為今天往前 '+(Number(f.value)+Number(offset))+' 天';
            return '含結束日共 '+(Number(f.value)+1)+' 天';
        }
        if (groupMetric && f.key==='days' && from && f.value!=='year') return;
        if (taxonomy[f.key]) return taxonomy[f.key]+' '+f.value.split(',').length+' 項';
        if (dailyRanking && f.key==='days') return from ? undefined : '含結束日共 '+(Number(f.value)+1)+' 天';
        return f.label+' '+selection;
    }).filter(Boolean);
    if (period) applied.unshift(appliedPeriod(period,range));
    // The dates actually read come first; the relative wording only explains how they were reached.
    if (tagTrend && (year || !(from && to)) && calendarDate(range?.from) && calendarDate(range?.to)) {
        const {from:start,to:end} = range;
        applied.unshift(start===end ? start : start+' 至 '+end);
    }
    // Daily and trend APIs keep taxonomy in the query, outside their filter
    // schema, and daily ones the relative end date too. Show those hidden inputs.
    if (dailyRanking || tagTrend) {
        for (const [key,label] of Object.entries(taxonomy)) {
            const value=[search[key]].flat().filter(Boolean).join(',');
            if (!known.has(key) && value) applied.push(label+' #'+value.replaceAll(',','、#'));
        }
        if (dailyRanking && !to && search.today && search.today!=='0') applied.push('結束日往前 '+search.today+' 天');
    }
    const form = <ReportFilterForm path={path} alignEnd>
        {Object.entries(search).filter(([key]) => !known.has(key) && key!=='offset' && (!sharedRange||key!=='analysis') && !period?.keys.includes(key))
            .flatMap(([key,value]) => [value].flat().map((v,i) => <input type="hidden" key={key+i} name={key} value={v}/>))}
        {period && <LivePeriodFields model={period}/>}
        {fields.map(filter=>taxonomy[filter.key] ? (
            <FilterPicker key={filter.key} name={filter.key} label={taxonomy[filter.key]} layout="pill" kind="tags"
                value={Array.isArray(search[filter.key]) ? search[filter.key] : filter.value ?? ''}/>
        ) : (
            <label className={ui.label} key={filter.key}>
                {dailyRanking && filter.key==='days' ? '往前日數（另含結束日）' : filter.label}
                {filter.type==='select' ? (
                    <select className={ui.input} name={filter.key} defaultValue={filter.value}>
                        {filter.options?.map(option => <option value={option.value} key={option.value}>{option.label}</option>)}
                    </select>
                ) : <input className={ui.input} type={filter.type} name={filter.key} defaultValue={filter.value}/>}
            </label>
        ))}
        <span className="flex items-center gap-3 self-end"><button type="submit" className={ui.primary}>套用</button>
            <a className="inline-flex min-h-11 items-center px-2 text-zinc-600 underline underline-offset-4 dark:text-zinc-400" href={path}>清除</a>
        </span>
        {dailyRanking && <p className="basis-full text-zinc-600 dark:text-zinc-300">填寫開始日期時，以該日為準。留白時才依往前日數計算。</p>}
        {reordered && <p className="basis-full">查詢時已依日期先後排列，欄位保留原始輸入。</p>}
        {groupMetric && <p className="basis-full leading-relaxed text-zinc-600 dark:text-zinc-300">
            從開始日期的次日算起，含結束日。起訖相同時只看當日。「今年起」以結束日當年的 1 月 1 日為起點。
        </p>}
    </ReportFilterForm>;
    const key=JSON.stringify([path,search,filters]);
    // The live ranking heading already shows the single observation date.
    if (path==='/live/periods' && period?.mode==='day' && applied.length===1 && applied[0]===period.date) {
        return <details key={key} className="group/applied mb-2 ml-2 inline-block max-w-full align-top text-sm open:ml-0 open:block sm:mb-4 sm:ml-0">
            <summary className="flex min-h-12 w-fit cursor-pointer list-none items-center rounded-lg border border-zinc-300 px-3 text-brand-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-brand-300 dark:hover:bg-zinc-900 [&::-webkit-details-marker]:hidden">
                <span className="group-open/applied:hidden">修改條件 ▾</span><span className="hidden group-open/applied:inline">收合條件 ▴</span>
            </summary>
            {form}
        </details>;
    }
    return sharedRange || filters.length > 3 || period
        ? <details key={key} className={'group/applied mb-4 rounded-xl border border-zinc-300 px-3 text-sm dark:border-zinc-700'+(path==='/live/periods'?' w-fit max-w-full open:w-full':'')}>
            <AppliedConditions label={applied.length ? undefined : '篩選條件'}>{applied.length ? filterDates(applied.join(' · ')) : '展開調整查詢範圍'}</AppliedConditions>
            {form}
        </details>
        : <div key={key}>{form}</div>;
}
