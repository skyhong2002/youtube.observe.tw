"use client";
import { Fragment, useEffect, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import TableScroller from "./TableScroller";

export type LiveSortValue = number | string | null;
export interface LiveSortColumn { key: string; label: string; numeric?: boolean; text?: boolean; className?: string; hint?: string }
export interface LiveSortRow {
    key: string; values: Record<string, LiveSortValue>; card: ReactNode; cells: ReactNode;
    /** Phone evidence behind a native disclosure; each fact is keyed by the column it explains. */
    detail?: { chart?: ReactNode; facts: LiveFact[]; links?: ReactNode };
    /** Values the closed card leaves out, by column key: the chosen sort's value must stay visible. */
    evidence?: Record<string, ReactNode>;
}
/** `name` announces a reading on the closed disclosure. */
export interface LiveFact { key: string; name?: string; content: ReactNode }
export type Sort = { key: string; descending: boolean };
/** Unknown values stay last in both directions; ties keep the incoming (viewer ranking) order. */
export function sortLiveRows<T extends Pick<LiveSortRow, "values">>(rows: T[], sort: Sort | null): T[] {
    if (!sort) return rows;
    return rows.map((row, index) => ({ row, index })).sort((a, b) => {
        const x = a.row.values[sort.key] ?? null, y = b.row.values[sort.key] ?? null;
        if (x === null || y === null) return x === y ? a.index - b.index : x === null ? 1 : -1;
        const order = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "zh-Hant-TW");
        return (sort.descending ? -order : order) || a.index - b.index;
    }).map(({ row }) => row);
}

/** What a closed phone card adds for the chosen sort; metrics it already leads with add nothing. */
export const sortEvidence = (row: Pick<LiveSortRow, "evidence">, sort: Sort | null) => (sort && row.evidence?.[sort.key]) || null;

/** The opened facts, without the one already shown on the card as the chosen sort's value. */
export const detailFacts = (row: Pick<LiveSortRow, "evidence" | "detail">, sort: Sort | null) =>
    (row.detail?.facts ?? []).filter((fact) => !(sortEvidence(row, sort) && fact.key === sort?.key));

/** Names what the disclosure still holds, so it never promises a reading the sort moved onto the card. */
export const detailLabel = (facts: LiveFact[]) => facts.flatMap((fact) => fact.name ?? []).join("、") + "與來源";

/** Sorts the listed live rows in the browser, as the legacy DataTables did; `complete` loads every
 * remaining row before a custom sort. */
export function LiveSortable({ columns, rows, rowClassName, tableClassName, complete }: { columns: LiveSortColumn[]; rows: LiveSortRow[]; rowClassName: string; tableClassName: string; complete?: string }) {
    const [sort, setSort] = useState<Sort | null>(null);
    const ordered = sortLiveRows(rows, sort);
    const choose = (key: string) => {
        const item = columns.find((entry) => entry.key === key);
        if (!item) return;
        setSort((current) => current?.key === key ? { key, descending: !current.descending } : { key, descending: !item.text });
    };
    const arrow = (key: string) => sort?.key === key ? (sort.descending ? "▼" : "▲") : "↕";
    const selected = sort?.key ?? "current";
    const descending = sort?.descending ?? true;
    const direction = selected==="start" ? (descending?"新到舊":"舊到新")
        : columns.find(column=>column.key===selected)?.text ? (descending?"反序":"正序")
        : descending?"高到低":"低到高";
    return <>
        <div className="live-sort mb-2 flex items-center gap-2 text-sm sm:hidden">
            <label className="flex min-w-0 flex-1 items-center gap-2">排序
                <select className="min-h-11 min-w-0 flex-1 rounded-full border border-zinc-300 bg-white px-3 dark:border-zinc-700 dark:bg-zinc-950" value={selected}
                    onChange={(event) => event.target.value==="current" ? setSort(null) : choose(event.target.value)}>
                    {columns.filter(item=>item.key!=="rank" || selected==="rank").map(item=>
                        <option key={item.key} value={item.key}>{item.key==="rank"?"原始名次":item.key==="trend"?"最近取樣增減率":item.label}</option>)}
                </select>
            </label>
            <button type="button" aria-label={"目前"+direction+"，切換排序方向"} className="min-h-11 shrink-0 rounded-full border border-zinc-300 px-3 dark:border-zinc-700"
                onClick={() => setSort(selected==="current" && !descending ? null : { key:selected, descending:!descending })}>
                {direction} {descending ? "▼" : "▲"}
            </button>
        </div>
        {sort && <p className="mb-2 text-xs text-zinc-600 dark:text-zinc-400">編號保留最後觀測在線的原始名次。</p>}
        {sort && complete && <LoadAll href={complete}/>}
        <ul aria-label="直播觀測清單" className="m-0 list-none space-y-2 p-0 sm:hidden">
            {ordered.map((row) => <li key={row.key} className="min-w-0 rounded-xl border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900">
                {row.card}
                {sortEvidence(row, sort) && <div className="mt-2 border-l-2 border-brand-600 pl-2 text-sm tabular-nums">{sortEvidence(row, sort)}</div>}
                {row.detail && <details className="group/detail mt-2 border-t border-zinc-200 dark:border-zinc-800">
                    <summary className="-mb-3 flex min-h-11 cursor-pointer list-none items-center gap-2 text-[13px] text-zinc-700 group-open/detail:mb-0 dark:text-zinc-300 [&::-webkit-details-marker]:hidden">
                        <span className="min-w-0 flex-1">{detailLabel(detailFacts(row, sort))}</span>{row.detail.chart}<span aria-hidden="true" className="shrink-0 group-open/detail:rotate-180">▾</span>
                    </summary>
                    <dl className="space-y-1.5 text-[13px] leading-normal">
                        {detailFacts(row, sort).map((fact) => <Fragment key={fact.key}>{fact.content}</Fragment>)}
                    </dl>
                    {row.detail.links}
                </details>}
            </li>)}
        </ul>
        <TableScroller label="直播觀測表，可左右捲動" className="hidden sm:block">
        <table className={tableClassName+" [&_td.number>strong]:text-base"}>
            <thead>
                <tr>
                    {columns.map((item) => <th key={item.key} className={item.className} aria-sort={sort?.key === item.key ? (sort.descending ? "descending" : "ascending") : undefined}>
                        <button type="button" title={item.hint} onClick={() => choose(item.key)} className={`live-sort-heading relative cursor-pointer hover:text-zinc-900 dark:hover:text-zinc-100 ${sort?.key === item.key ? "text-zinc-900 dark:text-zinc-100" : ""}`}>
                            {/* The arrow sits in the cell padding so sortable headers keep the table's widths. */}
                            {item.label}<span aria-hidden="true" className={`absolute top-1/2 -translate-y-1/2 text-[9px] ${item.numeric ? "-left-2.5" : "-right-2.5"} ${sort?.key === item.key ? "" : "opacity-40"}`}>{arrow(item.key)}</span>
                        </button>
                    </th>)}
                </tr>
            </thead>
            <tbody>
                {ordered.map((row) => <tr key={row.key} className={rowClassName}>{row.cells}</tr>)}
            </tbody>
        </table>
        </TableScroller>
    </>;
}
/** Mounted once a reader sorts a partly loaded list: replaces the page with every row, keeping the sort state. */
function LoadAll({ href }: { href: string }) {
    const router = useRouter();
    const [, startTransition] = useTransition();
    useEffect(() => { startTransition(() => router.replace(href, { scroll: false })); }, [href, router]);
    return <p className="mb-2 text-sm text-zinc-500" role="status">載入全部直播後排序…</p>;
}
