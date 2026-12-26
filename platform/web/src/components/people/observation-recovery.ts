import type {AiDaysData, Result, Search} from "@/lib/api";
import type {ReportData} from "@/lib/report-contract";
import {first} from "@/lib/format";
import type {ChannelComparison, PeopleCoverage, PeopleReport, PersonReport} from "../../../../shared/people";

/** The empty report asking for another date, with the filters its own API accepts. */
export type RecoverySource =
    | {kind: "people"}
    | {kind: "person"; name: string}
    | {kind: "comparison"}
    | {kind: "channel"; channelId: number};

/** `confirmed`: the same report has published analyses on this date.
 * `reference`: only the daily page has this date, so the report cannot promise results. */
export type Recovery =
    | {status: "confirmed"; date: string; events: number | null; channels: number | null; matches: number | null}
    | {status: "reference"; date: string};

export type ReadApi = <T>(path: string, search?: Search, options?: {optional?: boolean}) => Promise<Result<T>>;

/** The gateway buffers a page for at most 15 s and the report itself may use 12 s. */
export const RECOVERY_BUDGET_MS = 2500;

const isDay = (value: unknown): value is string => typeof value === "string"
    && /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(value+"T00:00:00Z").toJSON()?.startsWith(value) === true;

async function readData<T>(read: ReadApi, path: string, search: Search): Promise<T | null> {
    const result = await read<T>(path, search, {optional: true});
    return result.ok ? result.response.data : null;
}

/** The channel's daily page already picks its newest published day. Its source record says
 * whether that day is a full `oneday` analysis, the only type the insights report counts. */
export async function channelDate(read: ReadApi, channelId: number): Promise<Recovery | null> {
    const daily = await readData<ReportData & {period?: {to?: string | null}}>(read, `channels/${channelId}/ai/days`, {limit: "1"});
    const date = daily?.period?.to;
    if (!daily || !isDay(date)) return null;
    const sources = daily.sections?.find(section => section.key === "sources")?.rows ?? [];
    return daily.total > 0 && sources.some(row => row.type === "oneday")
        ? {status: "confirmed", date, events: daily.total, channels: null, matches: null}
        : {status: "reference", date};
}

type Checked = {coverage?: PeopleCoverage} & (PeopleReport | PersonReport | ChannelComparison);

/** One default daily-topics read supplies a real date. One single-day read of the report
 * itself then confirms it, with the reader's filters. No other date is ever tried. */
async function crossChannelDate(read: ReadApi, source: RecoverySource, search: Search, coverage: PeopleCoverage): Promise<Recovery | null> {
    const daily = await readData<AiDaysData>(read, "ai/days", {});
    if (!daily || !isDay(daily.date) || daily.source === "none") return null;
    const date = daily.date, day = {date, days: "1"};
    const reference: Recovery = {status: "reference", date};
    if (inWindow(date, coverage)) return reference;
    const one = {...day, limit: "1"};
    const checked = await (source.kind === "comparison" ? readData<Checked>(read, "ai/channel-comparison", day)
        : source.kind === "person" ? readData<Checked>(read, "people/"+encodeURIComponent(source.name),
            {...one, channelId: search.channelId, tone: search.tone})
        : readData<Checked>(read, "people", {...one, q: search.q}));
    if (!checked?.coverage?.observedDays) return reference;
    const channels = checked.coverage.channels;
    if ("channels" in checked && Array.isArray(checked.channels))
        return checked.channels.length ? {status: "confirmed", date, channels: checked.channels.length, matches: null,
            events: checked.channels.reduce((total, channel) => total + channel.events, 0)} : reference;
    return "total" in checked ? {status: "confirmed", date, channels, events: null, matches: checked.total} : reference;
}

const inWindow = (date: string, {from, to}: PeopleCoverage) => date >= from && date <= to;

export async function findRecovery(read: ReadApi, source: RecoverySource, search: Search, coverage: PeopleCoverage,
    budget = RECOVERY_BUDGET_MS): Promise<Recovery | null> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const expired = new Promise<null>(resolve => {timer = setTimeout(resolve, budget, null);});
    try {
        const found = await Promise.race([expired, source.kind === "channel"
            ? channelDate(read, source.channelId) : crossChannelDate(read, source, search, coverage)]);
        // A date inside a window that reported no analyses proves nothing about that report.
        return found && inWindow(found.date, coverage) ? {status: "reference", date: found.date} : found;
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

const labels = {q: "姓名", channelId: "頻道", tone: "語氣", camp: "政黨角度", angle: "報導視角", category: "新聞分類"};
/** Research filters carried by every recovery link. Paging is the only state dropped. */
export function keptFilters(search: Search) {
    const kept = Object.entries(labels).flatMap(([key, label]) => {
        const value = first(search[key])?.trim();
        return value ? [label+" "+(key === "channelId" ? "#"+value : value)] : [];
    });
    if (first(search.by) === "angle") kept.push("比較面向 報導視角");
    return kept;
}
