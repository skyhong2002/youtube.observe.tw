import Link from 'next/link';
import type {ReportMeta, Search} from '@/lib/api';
import {periodModel} from '@/lib/live-period-fields';
import {safeReportHref, type ReportData} from '@/lib/report-contract';
import {reportStyle as ui} from '@/lib/report-styles';
import {ExpandedFilters,filterDates} from './ExpandedFilters';
import {LivePeriodFields} from './LivePeriodFields';
import {ReportFilterForm} from './ReportFilterForm';
import {Tabs} from './ReportUI';

type Filters = NonNullable<ReportData['filters']>;
type TabRows = NonNullable<ReportData['tabRows']>;

export function ReportSwitches({path, rows}: {path: string; rows: TabRows}) {
    return <div className="flex flex-wrap items-start gap-x-6">
        {rows.map(row => <div key={row.label} className="min-w-0 max-w-full">
            <Tabs label={row.label} active={path} items={row.items.flatMap(item => {
                const href = safeReportHref(item.href);
                return href ? [{href, label: item.label, active: item.active === true}] : [];
            })}/>
        </div>)}
    </div>;
}

// Keep the API's choices and active state. Unknown or incomplete tab sets
// remain links so a new report option never disappears from the UI.
function trendChoice(path:string, row:TabRows[number]) {
    const key = row.label==='觀測度量' ? 'type' : row.label==='比較群組' ? 'group' : undefined;
    if (!key || row.items.length<2) return;
    const options = row.items.flatMap(item=>{
        const href = safeReportHref(item.href);
        const value = href?.startsWith(path+'?') && new URLSearchParams(href.slice(path.length+1)).get(key);
        return value ? [{...item,value}] : [];
    });
    const active = options.find(item=>item.active);
    if (!active || options.length!==row.items.length || new Set(options.map(item=>item.value)).size!==options.length) return;
    return {key, options, value:active.value, label:row.label};
}

export function DailyTrendControls({path, rows, filters, search, coverage}: {
    path: string; rows: TabRows; filters: Filters; search: Search; coverage: ReportMeta["coverage"];
}) {
    const period = periodModel(path, filters, search);
    const end = filters.find(field => field.key === 'today');
    if (!period || !end?.options) return <>
        <ReportSwitches path={path} rows={rows}/>
        <ExpandedFilters path={path} search={search} filters={filters}/>
    </>;
    const switches = rows.filter(row => row.label !== '期間');
    const choices = switches.map(row=>trendChoice(path,row));
    const unchanged = switches.filter((_,i)=>!choices[i]);
    const shortcuts = rows.find(row => row.label === '期間')?.items;
    const {from,to} = coverage;
    const range = typeof from==='string' && typeof to==='string' ? from+' 至 '+to : period.description;
    const dates = period.mode==='year' ? '年初至結束日 · '+range : period.description;
    const active = switches.map(row => row.items.find(item => item.active)?.label).filter(Boolean);
    const endLabel = end.options.find(item => item.value === end.value)?.label;
    return <details key={JSON.stringify([path, search])} className="group mb-4 rounded-xl border border-zinc-300 px-3 text-sm dark:border-zinc-700">
        <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 py-2 [&::-webkit-details-marker]:hidden">
            <span className="shrink-0 font-semibold">已套用</span>
            <span className="min-w-0 flex-1 leading-relaxed text-zinc-600 dark:text-zinc-300">
                <span className="block font-medium tabular-nums text-zinc-900 dark:text-zinc-100">{filterDates(dates)}</span>
                {[...active, endLabel && (from && from===to ? '單日圖表含當日' : '圖表' + endLabel.replace('（預設）', '') + '結束日')].filter(Boolean).join(' · ')}
            </span>
            <span className="shrink-0 text-brand-700 dark:text-brand-300"><span className="group-open:hidden">修改條件 ▾</span><span className="hidden group-open:inline">收合條件 ▴</span></span>
        </summary>
        <ReportFilterForm path={path} alignEnd>
            {Object.entries(search).filter(([key]) => key !== 'offset' && key !== 'today' && !period.keys.includes(key) && !choices.some(choice=>choice?.key===key))
                .flatMap(([key, value]) => [value].flat().map((v, i) => <input type="hidden" key={key+i} name={key} value={v}/>))}
            <LivePeriodFields model={period} compact/>
            {choices.map(choice=>choice && <label key={choice.key} className={ui.label}>{choice.label}
                <select name={choice.key} className={ui.input} defaultValue={choice.value}>
                    {choice.options.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
            </label>)}
            <label className={ui.label}>{end.label}
                <select className={ui.input} name={end.key} defaultValue={end.value}>
                    {end.options.map(option => <option value={option.value} key={option.value}>{option.label}</option>)}
                </select>
            </label>
            <span className="flex items-center gap-3">
                <button type="submit" className={ui.primary}>套用</button>
                <a className="inline-flex min-h-11 items-center px-2 text-zinc-600 underline underline-offset-4 dark:text-zinc-400" href={path}>清除</a>
            </span>
        </ReportFilterForm>
        <div className="mb-3 border-t border-(--line) pt-3">
            {unchanged.length>0 && <ReportSwitches path={path} rows={unchanged}/>}
            {shortcuts?.length ? <nav aria-label="期間快捷" className="flex flex-wrap items-center gap-2">
                <span className="text-[13px] text-zinc-600 max-sm:basis-full dark:text-zinc-300">沿用已套用條件，改以最近來源日結束</span>
                {shortcuts.map(item=>{
                    let target=safeReportHref(item.href);
                    if (target?.startsWith(path+'?') && typeof search.limit==='string') {
                        const params=new URLSearchParams(target.slice(path.length+1));
                        params.set('limit',search.limit);
                        target=path+'?'+params;
                    }
                    return target && <Link key={target} href={target} aria-current={item.active?"page":undefined}
                        className={ui.button+" aria-[current=page]:bg-brand-50 aria-[current=page]:text-brand-800 dark:aria-[current=page]:bg-brand-950 dark:aria-[current=page]:text-brand-200"}>
                        {item.label}
                    </Link>;
                })}
            </nav> : null}
        </div>
    </details>;
}
