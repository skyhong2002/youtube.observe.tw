import Link from "next/link";
import {mediaTones, type MediaTone, type ToneCounts} from "../../../../shared/people";
import type {Search} from "@/lib/api";
import {shiftDay} from "@/lib/ai-day-prompt-preview";
import {count} from "@/lib/format";
import {queryString} from "@/lib/query-string";
import {reportStyle as ui} from "@/lib/report-styles";

export const toneColors: Record<MediaTone, string> = {
    正面: "bg-emerald-600 dark:bg-emerald-400",
    負面: "bg-amber-600 dark:bg-amber-400",
    中立: "bg-slate-500 dark:bg-slate-400",
    混合: "bg-violet-600 dark:bg-violet-400",
    無法判斷: "bg-zinc-300 dark:bg-zinc-600",
};
export const toneTotal = (tones: ToneCounts) => mediaTones.reduce((n, tone) => n + tones[tone], 0);

export function ToneDot({tone}: {tone: MediaTone}) {
    return <span aria-hidden="true" className={"inline-block size-2 shrink-0 rounded-full " + toneColors[tone]} />;
}

/** Counts remain readable without a colour key or a hover. An unanalysed video is never neutral. */
export function ToneBar({tones, compact = false}: {tones: ToneCounts; compact?: boolean}) {
    const total = toneTotal(tones);
    if (!total) return <span className="text-xs text-zinc-600 dark:text-zinc-400">暫無語氣分析</span>;
    const observed = mediaTones.filter(tone => tones[tone] > 0);
    return <div className="min-w-0 space-y-1.5">
        <div aria-hidden="true" className={"flex overflow-hidden rounded-full " + (compact ? "h-1.5" : "h-2.5")}>
            {observed.map(tone => <span key={tone} className={toneColors[tone]} style={{flex: tones[tone]}} />)}
        </div>
        <div className={"flex flex-wrap gap-x-3 gap-y-1.5 tabular-nums text-zinc-700 dark:text-zinc-300 " + (compact ? "text-[13px]" : "text-sm")}>
            {observed.map(tone => <span className="inline-flex items-center gap-1 whitespace-nowrap" key={tone}>
                <ToneDot tone={tone}/>{tone} {count(tones[tone])}
                {!compact && <span className="text-xs text-zinc-600 dark:text-zinc-400">({(tones[tone] * 100 / total).toFixed(1)}%)</span>}
            </span>)}
        </div>
    </div>;
}

const windows = [1, 7, 28, 90];
/** The observation API caps each query at 90 days. Only the history pages can
 * supply dates outside this window, and their events can have a different scope. */
export function ObservationEmpty({title, path, search, date, days, channelId}: {
    title: string; path: string; search: Search; date: string; days: number; channelId?: number;
}) {
    const {offset: _offset, ...filters} = search;
    const end = days < 90 ? date : shiftDay(date, -90);
    const history = channelId ? `/channels/${channelId}/ai/days` : "/ai/days";
    return <section className="my-4 rounded-lg border border-dashed border-zinc-300 bg-zinc-50 px-4 py-5 text-center text-sm dark:border-zinc-700 dark:bg-zinc-900/60">
        <h2 className="text-base font-medium">{title}</h2>
        <p className="mt-2 text-pretty leading-relaxed text-zinc-600 dark:text-zinc-400">
            保留條件查詢其他期間，或先查閱{channelId ? "頻道每日分析" : "每日議題"}的日期，再用「自訂期間」核對。
        </p>
        <div className="mt-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
            {end >= "1001-01-01" && <Link prefetch={false} className={ui.button+" tabular-nums"}
                href={path+queryString({...filters, date:end, days:"90"})}>
                {days < 90 ? "查 90 天" : "往前查 90 天"} · {shiftDay(end,-89)} 至 {end}
            </Link>}
            <Link prefetch={false} className={ui.link+" inline-flex min-h-11 items-center"} href={history}>
                {channelId ? "查閱頻道每日分析" : "查閱每日議題"} →
            </Link>
            {days === 90 && search.date && <Link prefetch={false} className={ui.link+" inline-flex min-h-11 items-center"}
                href={path+queryString({...filters, date:undefined, days:"90"})}>回到最近 90 天</Link>}
        </div>
    </section>;
}
export function RangePicker({path, search, days, date}: {path: string; search: Search; days: number; date: string}) {
    const {offset: _offset, date: _date, days: _days, ...filters} = search;
    return <div className="flex flex-wrap items-start gap-x-1 gap-y-2 text-sm sm:gap-x-3">
        <nav aria-label="觀測天數" className="inline-flex rounded-lg bg-zinc-100 p-1 dark:bg-zinc-900">
            {windows.map(n => <Link key={n} aria-current={days === n ? "page" : undefined}
                className={"flex min-h-10 items-center whitespace-nowrap rounded-md px-2 font-medium sm:px-3 " + (days === n
                    ? "bg-white text-zinc-950 shadow-sm dark:bg-zinc-700 dark:text-white"
                    : "text-zinc-600 hover:bg-white/60 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100")}
                prefetch={false} href={path + queryString({...filters, date: search.date, days: String(n)})}>{n} 天</Link>)}
        </nav>
        <details key={date + "-" + days} className="group min-w-0">
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 px-1 text-zinc-700 hover:text-brand-700 dark:text-zinc-300 dark:hover:text-brand-400 [&::-webkit-details-marker]:hidden">
                {windows.includes(days) ? "自訂期間" : `自訂 ${days} 天`}
                <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" className="group-open:rotate-180">
                    <path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.5" fill="none"/>
                </svg>
            </summary>
            <form action={path} method="get" className="flex flex-wrap items-end gap-2 pb-2">
                {[...new URLSearchParams(queryString(filters))].map(([name, value], i) =>
                    <input key={i} type="hidden" name={name} value={value}/>)}
                <label className={ui.label}>結束日期<input className={ui.input} type="date" name="date" defaultValue={date} required/></label>
                <label className={ui.label}>天數（含當天）<input className={ui.input+" w-24"} type="number" name="days" min={1} max={90} required defaultValue={days}/></label>
                <button className={ui.primary}>套用</button>
                {search.date && <Link prefetch={false} className={ui.button} href={path + queryString({...filters, days: String(days)})}>回到最新</Link>}
            </form>
        </details>
    </div>;
}
