import Link from "next/link";
import {Suspense, type ReactNode} from "react";
import type {PeopleCoverage} from "../../../../shared/people";
import type {Search} from "@/lib/api";
import {shiftDay} from "@/lib/ai-day-prompt-preview";
import {count} from "@/lib/format";
import {queryString} from "@/lib/query-string";
import {reportStyle as ui} from "@/lib/report-styles";
import {findRecovery, keptFilters, type Recovery, type RecoverySource} from "./observation-recovery";

const minor = "text-zinc-600 dark:text-zinc-400";
const textLink = ui.link+" inline-flex min-h-11 items-center";
const dayGap = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000);
const range = (from: string, to: string) => from === to ? to : from+" 至 "+to;

interface EmptyProps {
    checked?: Recovery | null; title: string; path: string; search: Search; coverage: PeopleCoverage; source: RecoverySource;
}
const historyOf = (source: RecoverySource) => source.kind === "channel"
    ? {path: `/channels/${source.channelId}/ai/days`, label: "頻道每日分析", scope: "每日分析也收錄當日累計的版本，報導分析只計完整單日的分析。"}
    : {path: "/ai/days", label: "每日議題", scope: "每日議題把多家頻道的事件併成議題，"
        + (source.kind === "comparison" ? "觀點比較逐一計算各頻道的事件。" : "人物動向逐則計算各頻道事件提到的人名。")};

/** Both periods on one day scale, so a gap of weeks is visible before any switch. */
function GapScale({date, coverage: c}: {date: string; coverage: PeopleCoverage}) {
    const start = date < c.from ? date : c.from;
    const span = dayGap(start, date > c.to ? date : c.to) + 1;
    const at = (days: number) => 100 * days / span + "%";
    return <div aria-hidden="true" className="relative mx-1.5 my-4 h-4">
        <span className="absolute inset-x-0 top-1/2 h-px bg-zinc-300 dark:bg-zinc-700"/>
        <span className="absolute inset-y-0 min-w-2 rounded-sm border border-dashed border-zinc-500 bg-zinc-50 dark:border-zinc-400 dark:bg-zinc-900"
            style={date < c.from ? {right: 0, width: at(c.days)} : {left: 0, width: at(c.days)}}/>
        <span className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-brand-600 dark:bg-brand-400"
            style={{left: at(dayGap(start, date) + .5)}}/>
    </div>;
}

function matchText(source: RecoverySource, found: Extract<Recovery, {status: "confirmed"}>, filtered: boolean) {
    const facts = [found.channels !== null && count(found.channels)+" 個頻道", found.events !== null && count(found.events)+" 則事件"];
    if (found.matches !== null) facts.push(source.kind === "person"
        ? found.matches ? `${count(found.matches)} 則${filtered ? "符合條件的" : "相關"}事件` : `當日沒有${filtered ? "符合條件的" : "此人的"}事件`
        : found.matches ? `${count(found.matches)} 位${filtered ? "符合的" : ""}人物` : "當日沒有符合的人物");
    return facts.filter(Boolean).join(" · ");
}

/** `found` undefined = still checking, null = no date could be verified. */
export function RecoveryHint({found, path, search, coverage: c, source}: Omit<EmptyProps, "title"> & {found?: Recovery | null}) {
    const history = historyOf(source);
    if (!found) return <div className="mt-2">
        <p className={"leading-relaxed "+minor} role={found === undefined ? "status" : undefined}>
            {found === undefined ? "正在核對其他有分析的日期。" : "目前無法確認其他有分析的日期。"}
            也可到{history.label}查看實際日期，再用「自訂期間」核對。
        </p>
        <Link prefetch={false} className={textLink} href={history.path}>查閱{history.label} →</Link>
    </div>;

    const {date} = found;
    const dated = source.kind === "channel" ? history.path+"?date="+date : history.path+"/"+date;
    if (found.status === "reference") return <div className="mt-2">
        <p className={"leading-relaxed "+minor}>
            {history.label}有 <time className="tabular-nums" dateTime={date}>{date}</time> 的資料，但無法確認這份報表當日也有分析。{history.scope}
        </p>
        <Link prefetch={false} className={textLink} href={dated}>查閱 {date} {history.label} →</Link>
    </div>;

    const {offset: _offset, ...filters} = search;
    const kept = keptFilters(search);
    const from = shiftDay(date, 1 - c.days);
    const hit = found.matches !== 0;
    const distance = date < c.from ? "早 "+count(dayGap(date, c.from)) : "晚 "+count(dayGap(c.to, date));
    return <div className="mt-1">
        <GapScale date={date} coverage={c}/>
        <dl className="grid gap-3 tabular-nums sm:grid-cols-2">
            <div className="relative pl-5">
                <dt className={minor}><span aria-hidden="true" className="absolute left-0 top-1 size-3 rounded-full bg-brand-600 dark:bg-brand-400"/>可確認有分析的日期</dt>
                    <dd><time className="text-base font-semibold" dateTime={date}>{date}</time>
                        <span className={"block "+minor}>{matchText(source, found, kept.length > 0)}</span></dd>
            </div>
            <div className="relative pl-5">
                <dt className={minor}><span aria-hidden="true" className="absolute left-0 top-1 size-3 rounded-sm border border-dashed border-zinc-500 dark:border-zinc-400"/>目前查詢期間</dt>
                <dd>確認日比查詢期間{distance} 天</dd>
            </div>
        </dl>
        <Link prefetch={false} className={(hit ? ui.primary : ui.button)+" mt-4 w-full tabular-nums sm:w-auto"}
            href={path+queryString({...filters, date, days: String(c.days)})}>
            切換到 {range(from, date)}
        </Link>
        <p className={"mt-2 text-[13px] leading-relaxed "+minor}>
            沿用 {count(c.days)} 天{kept.length > 0 && <>，保留{kept.join("、")}</>}。
            {!hit && "同一期間的其他日子仍可能有符合的事件。"}
            {source.kind === "channel" && kept.length > 0 && "該期間未必有符合篩選的事件。"}
            日期取自{history.label}，並已核對該日的分析。期間內其他日子可能仍缺少分析，也可能另有更近的資料。
        </p>
        <div className="flex flex-wrap gap-x-4">
            <Link prefetch={false} className={textLink} href={dated}>查閱 {date} {history.label} →</Link>
            {!hit && <Link prefetch={false} className={textLink} href={"/people"+queryString({date, days: String(c.days)})}>看該期間全部人物 →</Link>}
        </div>
    </div>;
}

async function RecoveryLoader(props: Omit<EmptyProps, "title">) {
    // Loaded here so the views stay renderable without the server-only API client.
    const client = await import("@/lib/api").catch(() => null);
    const found = client && await findRecovery(client.api, props.source, props.search, props.coverage);
    return <RecoveryHint {...props} found={found}/>;
}

/** An empty period never changes the query by itself. With no analyses at all, look up one
 * verifiable date. With analyses but no match, the answer is real and needs no other date. */
export function ObservationEmpty({title, children, ...props}: EmptyProps & {children?: ReactNode}) {
    const {path, search, coverage: c, source} = props;
    const {offset: _offset, ...filters} = search;
    const end = c.days < 90 ? c.to : shiftDay(c.to, -90);
    const history = historyOf(source);
    return <section className="my-4 rounded-lg border border-zinc-300 bg-zinc-50 p-4 text-sm sm:p-5 dark:border-zinc-700 dark:bg-zinc-900/60">
        <h2 className="text-base font-semibold">{title}</h2>
        <p className={"mt-1 tabular-nums "+minor}>
            {range(c.from, c.to)} · {c.observedDays ? `${count(c.observedDays)} / ${count(c.days)} 天有分析，但沒有符合的結果` : `${count(c.days)} 天都沒有可用的分析`}
        </p>
        {c.observedDays ? <Link prefetch={false} className={textLink} href={history.path}>查閱{history.label} →</Link>
            : props.checked!==undefined ? <RecoveryHint {...props} found={props.checked}/>
            : <Suspense fallback={<RecoveryHint {...props}/>}><RecoveryLoader {...props}/></Suspense>}
        <div className="mt-3 border-t border-zinc-200 pt-3 dark:border-zinc-700">
            <h3 className={"text-[13px] font-medium "+minor}>其他查法</h3>
            <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
                {end >= "1001-01-01" && <Link prefetch={false} className={ui.button+" tabular-nums"}
                    href={path+queryString({...filters, date: end, days: "90"})}>
                    {c.days < 90 ? "查 90 天" : "往前查 90 天"} · {shiftDay(end, -89)} 至 {end}
                </Link>}
                {c.days === 90 && search.date && <Link prefetch={false} className={textLink}
                    href={path+queryString({...filters, date: undefined, days: "90"})}>回到最近 90 天</Link>}
            </div>
            {children}
        </div>
    </section>;
}
