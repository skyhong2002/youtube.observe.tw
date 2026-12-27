"use client";

import Link from "next/link";
import {useState} from "react";
import {mediaTones, type PeopleTrend} from "../../../../shared/people";
import {count} from "@/lib/format";
import {reportStyle as ui} from "@/lib/report-styles";
import {toneColors, ToneDot, toneTotal} from "./ObservationControls";

const labels = {events: "頻道事件", videos: "引用影片", tones: "報導語氣"};
type Metric = keyof typeof labels;
const metrics = Object.keys(labels) as Metric[];
const short = (day: string) => day.slice(5).replace("-", "/");

function describe(point: PeopleTrend, metric: Metric) {
    if (point.events == null) return "缺少分析";
    if (metric !== "tones") return metric === "events" ? count(point.events)+" 則" : count(point.videos)+" 支";
    if (!point.tones || !toneTotal(point.tones)) return "暫無語氣分析";
    return mediaTones.filter(tone => point.tones![tone]).map(tone => tone+" "+count(point.tones![tone])).join("、");
}

/** A single keyboard stop (arrow keys + Home/End), including the full 90-day window. */
export function ObservationTrend({trend, channelId, person}: {trend: PeopleTrend[]; channelId?: number; person?: string}) {
    const [selection, setMetric] = useState<Metric>("events");
    const [selected, setSelected] = useState<string>();
    if (!trend.length) return null;
    const hasTone = trend.some(point => point.tones && toneTotal(point.tones));
    const metric = selection === "tones" && !hasTone ? "events" : selection;
    // A widened window can end in weeks of missing analyses. Start on a day
    // the reader can inspect, while keeping every gap selectable.
    const current = trend.find(point => point.date === selected)
        ?? trend.findLast(point => point.events !== null && point.events > 0) ?? trend.at(-1)!;
    const value = (point: PeopleTrend) => metric === "tones"
        ? (point.tones ? toneTotal(point.tones) || null : null) : point[metric];
    const tallest = Math.max(1, ...trend.map(point => value(point) ?? 0));
    // Leave room above the tallest bar. Dense windows keep the selected-day readout.
    const labelWidth = tallest < 100 ? "@min-[20px]:block" : tallest < 1000 ? "@min-[28px]:block" : "@min-[52px]:block";
    const text = describe(current, metric);
    const dailyHref = channelId ? `/channels/${channelId}/ai/days?date=${current.date}`
        : person ? `/people/${encodeURIComponent(person)}?date=${current.date}&days=1#timeline` : undefined;
    return <section aria-label="逐日趨勢" className="min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <h2 className="text-base font-semibold">逐日趨勢</h2>
            <div role="group" aria-label="趨勢指標" className="flex gap-1 text-sm">
                {metrics.filter(key => key !== "tones" || hasTone).map(key => <button key={key} type="button" aria-pressed={metric === key}
                    className="min-h-10 rounded-md px-2 text-zinc-600 hover:bg-zinc-100 aria-pressed:bg-brand-50 aria-pressed:font-medium aria-pressed:text-brand-700 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:aria-pressed:bg-brand-950 dark:aria-pressed:text-brand-300"
                    onClick={() => setMetric(key)}>{labels[key]}</button>)}
            </div>
        </div>
        <div className="my-2 flex min-h-6 flex-wrap items-center gap-x-3 gap-y-1 text-sm tabular-nums" aria-live="polite">
            <time dateTime={current.date}>{current.date}</time>
            <strong>{text}</strong>
            {dailyHref && current.events != null && current.events > 0 &&
                <Link className={ui.link} prefetch={false} href={dailyHref}>當日事件 →</Link>}
        </div>
        <div className="relative focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand-600">
            <div aria-hidden="true" className="flex h-24 items-end gap-px border-b pt-5 border-zinc-200 dark:border-zinc-700">
                {trend.map(point => {
                    const n = value(point);
                    return <div key={point.date} className={"@container flex h-full min-w-0 flex-1 items-end justify-center " + (point === current ? "bg-zinc-100 dark:bg-zinc-800" : "")}>
                        {n == null ? <span className="h-full w-px border-l border-dashed border-zinc-400"/> :
                        <span className="relative w-3/4 max-w-12" style={{height: n ? `max(3px, ${100 * n / tallest}%)` : "2px"}}>
                            <span className={"absolute bottom-full left-1/2 hidden -translate-x-1/2 pb-0.5 text-xs font-medium tabular-nums "+labelWidth}>{count(n)}</span>
                            <span className={"flex h-full flex-col-reverse overflow-hidden rounded-t-sm " + (metric === "tones" ? "" : point === current
                                ? "bg-brand-600 dark:bg-brand-400" : "bg-zinc-500 dark:bg-zinc-400")}>
                                {metric === "tones" && point.tones && mediaTones.map(tone => point.tones![tone] > 0 &&
                                    <span key={tone} className={toneColors[tone]} style={{flex: point.tones![tone]}}/>)}
                            </span>
                        </span>}
                    </div>;
                })}
            </div>
            {trend.length > 1 && <input type="range" min={0} max={trend.length - 1} value={trend.indexOf(current)}
                aria-label={labels[metric]+"，選擇日期"} aria-valuetext={current.date+" "+text}
                className="absolute inset-0 m-0 h-full w-full cursor-crosshair opacity-0"
                onChange={event => setSelected(trend[event.currentTarget.valueAsNumber]!.date)}
                onPointerMove={event => {
                    if (event.pointerType !== "mouse" || event.buttons) return;
                    const rect = event.currentTarget.getBoundingClientRect();
                    const index = Math.floor((event.clientX - rect.left) / rect.width * trend.length);
                    if (trend[index]) setSelected(trend[index].date);
                }}/>}
        </div>
        <div aria-hidden="true" className="mt-1 flex justify-between text-xs tabular-nums text-zinc-600 dark:text-zinc-400">
            {trend.length <= 7 ? trend.map(point => <span className="flex-1 text-center" key={point.date}>{short(point.date)}</span>) : <>
                <span>{short(trend[0]!.date)}</span>
                <span>{short(trend[Math.floor(trend.length / 2)]!.date)}</span>
                <span>{short(trend.at(-1)!.date)}</span>
            </>}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-600 dark:text-zinc-400">
            {metric === "tones" ? mediaTones.map(tone => <span key={tone} className="inline-flex items-center gap-1"><ToneDot tone={tone}/>{tone}</span>) : <>
                <span className="inline-flex items-center gap-1"><span aria-hidden="true" className="size-2 rounded-sm bg-brand-600 dark:bg-brand-400"/>選取日</span>
                <span className="inline-flex items-center gap-1"><span aria-hidden="true" className="size-2 rounded-sm bg-zinc-500 dark:bg-zinc-400"/>其他日期</span>
            </>}
            {trend.some(point => value(point) == null) && <span>虛線表示缺少{metric === "tones" ? "語氣" : ""}分析</span>}
            {trend.length > 1 && <span>滑動或使用方向鍵查看每天數值</span>}
        </div>
    </section>;
}
