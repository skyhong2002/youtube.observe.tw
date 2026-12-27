import Link from "next/link";
import {eventPerspective} from "../../../../shared/ai-perspective";
import {personLabel} from "../../../../shared/people";
import {count} from "@/lib/format";
import {safeReportHref, type ReportData} from "@/lib/report-contract";
import {reportStyle as ui} from "@/lib/report-styles";
import {AiDateEmpty, DateJump} from "@/components/ai/AiDateControls";
import {channelDayHref, dayRange, isDay} from "@/lib/ai-date-evidence";
import {shiftDate, taipeiToday} from "@/lib/ai-hours-board";
import {rangeDays} from "@/lib/ai-periods-board";

type Row = ReportData["rows"][number];
const text = (value: Row[string]) => typeof value === "string" ? value : "";
const minor = "text-sm text-zinc-600 dark:text-zinc-400";

/** Keep the standard report for weekly, unlinked or partially upgraded results. An empty daily
 * period still gets this view, for its date controls. */
export function channelDailyList(path: string, data: ReportData & {period?: {from?: string | null; to?: string | null}}) {
    const channelId = path.match(/^\/channels\/(\d+)\/ai\/days(?:\/\d{4}-\d{2}-\d{2})?$/)?.[1];
    if (!channelId) return null;
    const stored = data.sections?.find(section => section.key === "sources")?.rows ?? [];
    // No rows on a later page is a paging state, which the pagination explains.
    if (!data.rows.length && (data.total !== 0 || stored.some(row => row.type === "week"))) return null;
    const base = `/channels/${channelId}/ai/days`;
    const entries = [];
    for (const row of data.rows) {
        const cell = row.title, date = text(row.date);
        if (!cell || typeof cell !== "object" || !text(cell.value) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
        const href = safeReportHref(cell.href);
        if (!href?.startsWith(base+"?")) return null;
        const query = new URLSearchParams(href.slice(base.length+1));
        if (!/^\d+$/.test(query.get("pk") ?? "") || query.get("event") !== cell.value) return null;
        const source = row.source && typeof row.source === "object" ? row.source : undefined;
        const sourceHref = base+"?pk="+query.get("pk");
        const perspective = eventPerspective({
            title:text(cell.value), category:text(row.category), description:text(row.description),
            angle:text(row.angle), camp:text(row.camp), focus:text(row.focus),
            campEvidence:typeof row.campEvidence === "string" ? row.campEvidence : undefined
        });
        const displayRow: Row = {...row, angle: perspective.angle, camp: perspective.camp,
            ...(perspective.focus ? {focus: perspective.focus} : {})};
        entries.push({row: displayRow, date, href,
            title: text(cell.value), source, sourceHref, derived: perspective.derived});
    }
    // Keep the overview anchored to the requested end date even on later pages.
    const {from, to} = data.period ?? {};
    const end = isDay(to) ? to : entries[0]?.date ?? null;
    const start = end && isDay(from) && from <= end ? from : end;
    // The API's own limit; the span is the only condition a date switch can keep here.
    const days = start && end ? Math.min(90, rangeDays(start, end)) : 1;
    return {entries, channelId, start, end, days, total:data.total, metrics:data.metrics ?? []};
}

function People({row, date, channelId}: {row: Row; date: string; channelId: string}) {
    const names = text(row.people).split("、").map(name => name.trim()).filter(Boolean);
    if (!names.length) return null;
    return <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-xs text-zinc-600 dark:text-zinc-400">提及人物</span>
        {names.map((name, i) => personLabel(name)
            ? <Link key={i} prefetch={false} className={ui.tag+" min-h-10 items-center text-sm hover:underline"}
                aria-label={name+"，查看人物動向"} href={`/people/${encodeURIComponent(name)}?date=${date}&days=1&channelId=${channelId}#timeline`}>{name}<span className="ml-1 text-brand-700 dark:text-brand-400" aria-hidden="true">→</span></Link>
            : <span key={i} className={ui.tag}>{name}</span>)}
    </div>;
}

export function ChannelDailyList({list}: {list: NonNullable<ReturnType<typeof channelDailyList>>}) {
    const {entries, channelId, metrics, total, start, end, days} = list;
    const period = start && end ? dayRange(start, end) : null;
    const step = (offset: number) => {
        const date = shiftDate(end!, offset);
        return {date, href: channelDayHref(channelId, date, days), label: dayRange(shiftDate(date, 1 - days), date)};
    };
    const previous = end && step(-days), next = end && step(days);
    const observed = metrics.find(metric => metric.label === "已觀測分析日期");
    const notices = metrics.filter(metric => metric !== observed && metric.value !== 0);
    return <section aria-label="頻道每日事件" className="min-w-0 wrap-anywhere">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 className="text-lg font-semibold tabular-nums">{period && period+" "}頻道事件</h2>
            <span className={minor}>共 {count(total)} 則{observed && observed.value !== 1 && " · "+count(observed.value)+" 天有分析"}</span>
            <Link prefetch={false} href={`/channels/${channelId}/insights?${end ? `date=${end}&` : ""}days=7`}
                className={ui.link+" ml-auto inline-flex min-h-10 items-center text-sm"}>看 7 天報導分析 →</Link>
        </div>
        <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
            <DateJump action={`/channels/${channelId}/ai/days`} date={end} keep={{days: days > 1 ? String(days) : undefined}}
                previous={previous||undefined} next={next&&next.date<=taipeiToday()?next:undefined}>
                {days > 1 && <span className={minor}>一次看 {count(days)} 天（含當天）</span>}
            </DateJump>
        </div>
        {notices.length > 0 && <p className="mb-2 text-sm text-amber-800 dark:text-amber-300" role="status">
            {notices.map(metric => metric.label+" "+count(metric.value)+(metric.unit ? " "+metric.unit : "")).join(" · ")}
        </p>}
        {!entries.length && <AiDateEmpty title={period ? `${period} 沒有可呈現的頻道事件` : "這個頻道目前沒有可呈現的每日事件"}
            description="這裡只列已完成的 AI 每日分析。沒有事件不代表頻道當天沒有發布影片。"
            query={{kind: "channel", channelId, from: start, to: end, days}} kept={days > 1 ? ` ${count(days)} 天的查詢範圍` : undefined}>
            <Link className={ui.link} href={`/channels/${channelId}/videos`} prefetch={false}>看頻道影片</Link>
        </AiDateEmpty>}
        {entries.length > 0 && <div className="divide-y divide-zinc-200 border-t border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
            {entries.map(({row, title, date, href, source, sourceHref, derived}) => <article key={href}
                className="grid min-w-0 gap-2 py-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:gap-8 lg:py-5">
                <div className="min-w-0">
                    <header className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] tabular-nums text-zinc-600 dark:text-zinc-400">
                        <time dateTime={date}>{date}</time>
                        {text(row.category) && <span className={ui.tag}>{text(row.category)}</span>}
                        <span>引用 {count(typeof row.videos === "number" ? row.videos : null)} 支影片</span>
                        {source && (source.href === sourceHref
                            ? <Link href={sourceHref} prefetch={false} className="inline-flex min-h-7 items-center hover:underline">來源 {text(source.value)}</Link>
                            : <span>來源 {text(source.value)}</span>)}
                    </header>
                    <h3 className="mt-2 text-base font-semibold leading-relaxed lg:text-lg">
                        <Link prefetch={false} href={href} className="group block hover:underline">
                            {title} <span className={"whitespace-nowrap text-sm font-medium "+ui.link}>看事件 →</span>
                        </Link>
                    </h3>
                    {text(row.description) && <p className="mt-1 text-sm leading-6 text-zinc-700 dark:text-zinc-300">{text(row.description)}</p>}
                    <People row={row} date={date} channelId={channelId}/>
                </div>
                <dl className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] content-start gap-x-3 gap-y-1 text-[13px] leading-relaxed lg:border-l lg:border-zinc-200 lg:pl-5 lg:text-sm dark:lg:border-zinc-800">
                    {([["focus","報導焦點"],["angle","報導角度"],["camp","陣營描述"],["keywords","關鍵字"],["places","地點"]] as const).map(([key, label]) =>
                        text(row[key]) && <div key={key} className="contents">
                            <dt className="whitespace-nowrap text-zinc-600 dark:text-zinc-400">{label}</dt>
                            <dd>{text(row[key])}</dd>
                        </div>)}
                    {derived && <div className="col-span-2 text-xs text-zinc-600 dark:text-zinc-400"><dt className="sr-only">判讀依據</dt><dd>查看事件可核對原始判讀</dd></div>}
                </dl>
            </article>)}
        </div>}
    </section>;
}
