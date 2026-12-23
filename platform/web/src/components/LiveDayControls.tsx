import Link from "next/link";
import type {ReportMeta, Search} from "@/lib/api";
import {count, first, taipeiCalendarDate} from "@/lib/format";
import {queryString} from "@/lib/query-string";
import type {ReportData} from "@/lib/report-contract";
import {reportStyle as ui} from "@/lib/report-styles";
import {filterDates} from "./ExpandedFilters";
import {FilterPicker} from "./FilterPicker";
import {ReportFilterForm} from "./ReportFilterForm";
import {mayorDay as shift} from "./mayor-dates";

const path = "/live/days";
const earliest = "2022-11-19"; // livePeriod's inclusive lower bound
const day = (value:unknown):value is string => typeof value==="string" && shift(value,0)===value;
const modes = {day:"單日",range:"日期區間",recent:"回看日數"};
const taxonomy:Record<string,string> = {tagid:"分類全符合",or:"分類任一符合",not:"排除分類"};

// /live/days and /live/days/:date share a reader with /live/periods. Its
// navigation can point to that sibling, so take only the API's calendar bound.
export function liveCalendar(data:ReportData, meta:ReportMeta) {
    const {from,to} = meta.coverage;
    if (!day(from) || !day(to) || from>to || from<earliest) return;
    const href = data.navigation?.find(item=>item.label==="今日")?.href;
    const bound = href && new URLSearchParams(href.split("?")[1]).get("date");
    const today = day(bound) ? bound : taipeiCalendarDate(meta.requestedAt);
    const days = (Date.parse(to)-Date.parse(from))/86400000+1;
    if (!day(today) || to>today || days>90) return;
    return {from,to,today,days};
}

function hiddenFields(search:Search) {
    return Object.entries(search).flatMap(([name,value])=>[value].flat().map((v,i)=>
        v!==undefined && <input key={name+i} type="hidden" name={name} value={v}/>));
}

// live-history collapses the whole period to one positive peak per video
// before pagination. Only a separate day query can tell us that day's rank.
function RankingScope({calendar,href,total,sourceRows}:{
    calendar:NonNullable<ReturnType<typeof liveCalendar>>; href:(date:string)=>string;
    total:number; sourceRows:ReportMeta["coverage"]["sourceRows"];
}) {
    const {from,days} = calendar;
    if (days===1) {
        if (total!==0) return null;
        const logs = typeof sourceRows==="number" && Number.isSafeInteger(sourceRows) && sourceRows>=0
            ? "符合條件的來源日誌 "+count(sourceRows)+" 筆。" : "來源日誌筆數未提供。";
        return <p className="mt-2 text-zinc-600 dark:text-zinc-300">{logs}只有大於零的峰值會上榜，缺少取樣不代表在線人數為零。</p>;
    }
    const links = Array.from({length:days},(_,i)=>{
        const date = shift(from,i)!;
        return <Link key={date} href={href(date)} prefetch={false} aria-label={"單查 "+date+" 直播排行"}
            className={ui.link+" inline-flex min-h-11 items-center px-2 tabular-nums underline underline-offset-4"}>
            {date.slice(5).replace("-","/")}
        </Link>;
    });
    return <div className="mt-2 text-sm leading-relaxed text-zinc-600 dark:text-zinc-300">
        <p>每部影片只列區間內最高的實測在線人數，且須大於零。峰值可能落在別日，排行也會分頁，無法從本頁判定某日無結果或缺資料。</p>
        {days<=4 ? <div className="flex flex-wrap items-center">依原條件單查{links}</div>
            : <details><summary className={ui.link+" min-h-11 w-fit cursor-pointer py-2.5"}>依原條件逐日查詢（{days} 日）</summary>
                <div className="flex flex-wrap">{links}</div></details>}
    </div>;
}

export function LiveDayControls({calendar,search,data,coverage,datedPath}:{
    calendar:NonNullable<ReturnType<typeof liveCalendar>>; search:Search;
    data:ReportData; coverage:ReportMeta["coverage"]; datedPath:boolean;
}) {
    const {from,to,today,days} = calendar;
    const range = from!==to;
    const keep = Object.fromEntries(Object.entries(search).filter(([key])=>!["date","days","from","to","offset"].includes(key)));
    const hidden = hiddenFields(keep);
    const href = (date:string)=>path+queryString({...keep,date});
    // Mirror livePeriod precedence, including a one-day relative window and
    // a dated path that overrides query.date and query.days.
    const mode = first(search.from) ? "range" : datedPath || first(search.date) ? "day"
        : first(search.days) ? "recent" : range ? "range" : "day";
    const period:Search = mode==="recent" ? {days:search.days} : mode==="day" ? {date:to}
        : first(search.from) ? {from:search.from,to:search.to} : {from,to};
    const step = (back:boolean)=>{
        const label = range ? (back?"區間前一日":"區間後一日") : (back?"上一日":"下一日");
        const date = shift(back?from:to,back?-1:1)!;
        const arrow = <span aria-hidden="true" className="text-lg">{back?"←":"→"}</span>;
        const content = mode==="day" ? arrow : <>{back && arrow}{label}{!back && arrow}</>;
        const style = "inline-flex min-h-11 shrink-0 items-center justify-center gap-1 rounded-lg border border-zinc-300 dark:border-zinc-700 "+(mode==="day"?"w-11":"px-2");
        return date<earliest || date>today
            ? <button type="button" disabled aria-label={label} aria-describedby="live-day-hint" className={style+" text-zinc-400 dark:text-zinc-600"}>{content}</button>
            : <Link href={href(date)} prefetch={false} title={label+" "+date} aria-label={label+" "+date}
                className={style+" hover:bg-zinc-100 dark:hover:bg-zinc-800"}>{content}</Link>;
    };
    const hint = <div id="live-day-hint" className="text-[13px] leading-5 text-zinc-600 dark:text-zinc-400">
        {to===today ? "已到台北今日，無法前往下一日。" :
            <Link className={ui.link+" mr-3 inline-flex min-h-11 items-center text-sm"} href={href(today)} prefetch={false}>回到今日</Link>}
        {from===earliest && "已到最早可查日期。"}
        {mode==="day" && to!==today && "當天可能沒有觀測。"}
    </div>;
    const fields = (data.filters??[]).filter(f=>!["date","from","to","days"].includes(f.key));
    const applied = [
        mode==="recent" ? "回看 "+days+" 日" : modes[mode],
        range ? from+" 至 "+to+(mode==="range"?"（"+days+" 日）":"") : to,
        ...fields.filter(f=>f.value).map(f=>taxonomy[f.key] ? taxonomy[f.key]+" #"+f.value.split(",").join("、#") : f.label+"「"+f.value+"」"),
        "上榜 "+count(data.total)+" 部影片",
    ].join(" · ");
    const extra = Object.fromEntries(Object.entries(keep).filter(([key])=>!fields.some(f=>f.key===key)));
    return <div key={JSON.stringify([calendar,search,datedPath])} className="mb-4 text-sm">
        {/* Native radios outside the GET forms keep the mode keyboard-accessible
            without JS. Hidden panels never contribute controls or validation. */}
        <fieldset className="group/live min-w-0">
            <legend className="sr-only">直播查詢方式（台北時間）</legend>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <div className="grid grid-cols-3 rounded-lg bg-zinc-100 p-0.5 max-sm:w-full dark:bg-zinc-800">
                    {Object.entries(modes).map(([value,label])=><label key={value}
                        className="flex min-h-11 cursor-pointer items-center justify-center rounded-md px-2 font-medium has-[:checked]:bg-white has-[:checked]:text-brand-700 has-[:checked]:shadow-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brand-600 dark:has-[:checked]:bg-zinc-950 dark:has-[:checked]:text-brand-300">
                        <input type="radio" name="live-mode" className="sr-only" value={value} defaultChecked={mode===value}/>{label}
                    </label>)}
                </div>
                <form aria-label="切換每日直播日期" action={path} method="get"
                    className="hidden min-w-0 items-center gap-1 group-has-[input[value=day]:checked]/live:flex max-sm:w-full">
                    {hidden}
                    {mode==="day" && step(true)}
                    <input aria-label="指定單日日期" className={ui.input+" min-w-0 max-sm:w-0 max-sm:flex-1 max-sm:px-1.5"} type="date"
                        name="date" required min={earliest} max={today} defaultValue={to}/>
                    {mode==="day" && step(false)}
                    <button className={ui.primary+" shrink-0"} type="submit">前往</button>
                </form>
                {mode==="day" && <div className="hidden group-has-[input[value=day]:checked]/live:block">{hint}</div>}
                <div className="hidden min-w-0 group-has-[input[value=range]:checked]/live:block max-sm:w-full [&_form]:my-0">
                    <ReportFilterForm path={path} alignEnd>
                        {hidden}
                        <div className="grid min-w-0 grid-cols-2 gap-2 max-sm:flex-1 max-[380px]:basis-full [&_input]:min-w-0 [&_input]:px-1.5">
                            <label className={ui.label}>開始日期（最多 90 日）<input className={ui.input} type="date" name="from" min={earliest} max={today} required defaultValue={from}/></label>
                            <label className={ui.label}>結束日期<input className={ui.input} type="date" name="to" min={earliest} max={today} defaultValue={to}/></label>
                        </div>
                        <button className={ui.primary+" max-sm:px-2.5"}>查區間</button>
                    </ReportFilterForm>
                </div>
                <form action={path} method="get" className="hidden items-end gap-2 group-has-[input[value=recent]:checked]/live:flex">
                    {hidden}
                    <label className={ui.label}>回看日數（含台北今日）<input type="number" name="days" className={ui.input} min={1} max={90} required defaultValue={first(search.days)||7}/></label>
                    <button className={ui.primary+" shrink-0"}>查最近幾日</button>
                </form>
                {mode!=="day" && <div className="flex flex-wrap items-center gap-x-3">
                    <div className="flex items-center gap-1">{step(true)}{step(false)}</div>
                    {hint}
                </div>}
            </div>
        </fieldset>
        <details className="group mt-2 rounded-xl border border-zinc-300 px-3 dark:border-zinc-700">
            <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 py-2 [&::-webkit-details-marker]:hidden">
                <span className="shrink-0 font-semibold">已套用</span>
                <span className="min-w-0 text-zinc-600 [overflow-wrap:anywhere] dark:text-zinc-300">{filterDates(applied)}</span>
                <span className={ui.link+" ml-auto shrink-0"}>篩選條件 <span aria-hidden="true" className="inline-block group-open:rotate-180">▾</span></span>
            </summary>
            <ReportFilterForm path={path} alignEnd>
                {hiddenFields({...extra,...period})}
                {fields.map(f=>taxonomy[f.key] ? <FilterPicker key={f.key} name={f.key} label={taxonomy[f.key]} layout="pill" kind="tags" value={search[f.key]??f.value}/>
                    : <label key={f.key} className={ui.label}>{f.label}<input className={ui.input} type={f.type} name={f.key} defaultValue={f.value}/></label>)}
                <button type="submit" className={ui.primary}>套用</button>
                <a className={ui.link+" inline-flex min-h-11 items-center px-2"} href={path}>清除</a>
            </ReportFilterForm>
        </details>
        <RankingScope calendar={calendar} href={href} total={data.total} sourceRows={coverage.sourceRows}/>
    </div>;
}
