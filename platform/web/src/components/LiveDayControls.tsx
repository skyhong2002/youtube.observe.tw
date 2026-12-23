import Link from "next/link";
import type {ReportMeta, Search} from "@/lib/api";
import {first, taipeiCalendarDate} from "@/lib/format";
import {queryString} from "@/lib/query-string";
import type {ReportData} from "@/lib/report-contract";
import {reportStyle as ui} from "@/lib/report-styles";
import {ExpandedFilters} from "./ExpandedFilters";
import {ReportFilterForm} from "./ReportFilterForm";
import {mayorDay as shift} from "./mayor-dates";

const path = "/live/days";
const earliest = "2022-11-19"; // livePeriod's inclusive lower bound
const day = (value:unknown):value is string => typeof value==="string" && shift(value,0)===value;

// /live/days and /live/days/:date share a reader with /live/periods. Its
// navigation can point to that sibling, so take only the API's calendar bound.
export function liveCalendar(data:ReportData, meta:ReportMeta) {
    const {from,to} = meta.coverage;
    if (!day(from) || !day(to) || from>to || from<earliest) return;
    const href = data.navigation?.find(item=>item.label==="今日")?.href;
    const bound = href && new URLSearchParams(href.split("?")[1]).get("date");
    const today = day(bound) ? bound : taipeiCalendarDate(meta.requestedAt);
    if (!day(today) || to>today) return;
    return {from,to,today};
}

export function LiveDayControls({calendar,search,filters}:{
    calendar:NonNullable<ReturnType<typeof liveCalendar>>; search:Search; filters:NonNullable<ReportData["filters"]>;
}) {
    const {from,to,today} = calendar;
    const range = from!==to;
    const keep = Object.fromEntries(Object.entries(search).filter(([key])=>!["date","days","from","to","offset"].includes(key)));
    const hidden = Object.entries(keep).flatMap(([name,value])=>[value].flat().map((v,i)=>
        v!==undefined && <input key={name+i} type="hidden" name={name} value={v}/>));
    const href = (date:string)=>path+queryString({...keep,date});
    const step = (back:boolean)=>{
        const label = range ? (back?"區間前一日":"區間後一日") : (back?"上一日":"下一日");
        const date = shift(back?from:to,back?-1:1)!;
        const arrow = <span aria-hidden="true" className="text-lg">{back?"←":"→"}</span>;
        const style = "inline-flex size-11 shrink-0 items-center justify-center rounded-lg border border-zinc-300 dark:border-zinc-700";
        return date<earliest || date>today
            ? <button type="button" disabled aria-label={label} aria-describedby="live-day-hint" className={style+" text-zinc-400 dark:text-zinc-600"}>{arrow}</button>
            : <Link href={href(date)} prefetch={false} title={label+" "+date} aria-label={label+" "+date}
                className={style+" hover:bg-zinc-100 dark:hover:bg-zinc-800"}>{arrow}</Link>;
    };
    const fields = filters.filter(f=>!["date","from","to","days"].includes(f.key));
    // Retain relative windows when editing only the taxonomy. A dated path
    // has to become a query date when the form submits to the base route.
    const period = first(search.from) ? {from:search.from,to:search.to}
        : !range ? {date:to} : first(search.days) ? {days:search.days} : {from,to};
    return <div key={JSON.stringify([calendar,search])} className="mb-4 text-sm">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <form aria-label="切換每日直播日期" action={path} method="get" className="flex min-w-0 items-center gap-1 max-sm:w-full">
                {hidden}
                {step(true)}
                <input aria-label="指定單日日期" className={ui.input+" min-w-0 max-sm:w-0 max-sm:flex-1 max-sm:px-1.5"} type="date"
                    name="date" required min={earliest} max={today} defaultValue={to}/>
                {step(false)}
                <button className={ui.button+" shrink-0"} type="submit">前往</button>
            </form>
            <p id="live-day-hint" className="text-[13px] leading-5 text-zinc-600 dark:text-zinc-400">
                {to===today ? "已到台北今日，無法前往下一日。" :
                    <Link className={ui.link+" mr-3 inline-flex min-h-9 items-center text-sm"} href={href(today)} prefetch={false}>回到今日</Link>}
                {from===earliest && "已到最早可查日期。"}
                {range?"箭頭查區間外的相鄰日，前往只查指定日。":to===today?"各日可能缺資料。":"按日曆換日，當天可能沒有觀測。"}
            </p>
        </div>
        <div className="mt-2 flex flex-wrap items-start gap-x-3">
            <details className="group/period max-w-full open:basis-full">
                <summary className={ui.link+" flex min-h-11 w-fit cursor-pointer list-none items-center gap-1 [&::-webkit-details-marker]:hidden"}>
                    {range?"調整查詢期間":"查詢多日"}<span aria-hidden="true" className="group-open/period:rotate-180">▾</span>
                </summary>
                <div className="flex flex-wrap items-end gap-x-6 border-t border-(--line)">
                    <ReportFilterForm path={path} alignEnd>
                        {hidden}
                        <div className="grid min-w-0 grid-cols-2 gap-2 max-[360px]:grid-cols-1 [&_input]:min-w-0 [&_input]:px-1.5">
                            <label className={ui.label}>開始日期<input className={ui.input} type="date" name="from" min={earliest} max={today} required defaultValue={from}/></label>
                            <label className={ui.label}>結束日期<input className={ui.input} type="date" name="to" min={earliest} max={today} defaultValue={to}/></label>
                        </div>
                        <button className={ui.button}>查區間（最多 90 日）</button>
                    </ReportFilterForm>
                    <form action={path} method="get" className="mb-4 flex items-end gap-2">
                        {hidden}
                        <label className={ui.label}>回看日數（含台北今日）<input type="number" name="days" className={ui.input} min={1} max={90} required defaultValue={first(search.days)||7}/></label>
                        <button className={ui.button+" shrink-0"}>查最近幾日</button>
                    </form>
                </div>
            </details>
            {fields.length>0 && <div className="min-w-0 flex-1 has-[details[open]]:basis-full">
                <ExpandedFilters path={path} search={{...keep,...period}} filters={fields}/>
            </div>}
        </div>
    </div>;
}
