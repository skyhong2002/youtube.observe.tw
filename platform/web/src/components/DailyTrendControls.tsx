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

/** The API's quick links replace the period or switch one metric/group.
 * The date form preserves the selected group and metric on submission. */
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
    const shortcuts = rows.find(row => row.label === '期間')?.items;
    const {from,to} = coverage;
    const range = typeof from==='string' && typeof to==='string' ? from+' 至 '+to : period.description;
    const dates = period.mode==='year' ? '年初至結束日 · '+range : period.description;
    const active = switches.map(row => row.items.find(item => item.active)?.label).filter(Boolean);
    const endLabel = end.options.find(item => item.value === end.value)?.label;
    return <details key={JSON.stringify([path, search])} className="group mb-4 rounded-xl border border-zinc-300 px-3 text-sm dark:border-zinc-700">
        <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 py-2 [&::-webkit-details-marker]:hidden">
            <span className="shrink-0 font-semibold text-brand-700 dark:text-brand-300">篩選條件</span>
            <span className="min-w-0 leading-relaxed text-zinc-600 dark:text-zinc-300">
                <span className="block font-medium tabular-nums text-zinc-900 dark:text-zinc-100">{filterDates(dates)}</span>
                {[...active, endLabel && (from && from===to ? '單日圖表含當日' : '圖表' + endLabel.replace('（預設）', '') + '結束日')].filter(Boolean).join(' · ')}
            </span>
            <span aria-hidden="true" className="ml-auto group-open:rotate-180">▾</span>
        </summary>
        <ReportFilterForm path={path} alignEnd>
            {Object.entries(search).filter(([key]) => key !== 'offset' && key !== 'today' && !period.keys.includes(key))
                .flatMap(([key, value]) => [value].flat().map((v, i) => <input type="hidden" key={key+i} name={key} value={v}/>))}
            <LivePeriodFields model={period}/>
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
            <p className="mb-2 text-[13px] text-zinc-600 dark:text-zinc-300">直接切換報表 · 不會套用上方未送出的修改</p>
        <ReportSwitches path={path} rows={switches}/>
        {shortcuts?.length ? <nav aria-label="期間快捷" className="flex flex-wrap items-center gap-2 border-y border-(--line) py-2">
            <span className="text-zinc-600 dark:text-zinc-300">期間快捷 · 改以最近來源日結束</span>
            {shortcuts.map(item=>{
                const href=safeReportHref(item.href);
                return href && <Link key={href} href={href} aria-current={item.active?"page":undefined}
                    className={ui.button+" aria-[current=page]:bg-brand-50 aria-[current=page]:text-brand-800 dark:aria-[current=page]:bg-brand-950 dark:aria-[current=page]:text-brand-200"}>
                    {item.label}
                </Link>;
            })}
        </nav> : null}
        </div>
    </details>;
}
