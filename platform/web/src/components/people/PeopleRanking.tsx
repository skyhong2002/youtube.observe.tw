import type {DefaultWindow} from "./default-window";
import Link from "next/link";
import type {PeopleReport, ToneCounts} from "../../../../shared/people";
import {mediaTones} from "../../../../shared/people";
import type {Search} from "@/lib/api";
import {count, first} from "@/lib/format";
import {queryString} from "@/lib/query-string";
import {reportStyle as ui} from "@/lib/report-styles";
import {SEARCH_MAX_LENGTH} from "../../../../shared/report-limits";
import {ExpandableTabs} from "../TabRowScroll";
import Sparkline, {DIRECTION_TEXT, seriesDirection} from "../Sparkline";
import {toneColors, ToneDot, toneTotal} from "./ObservationControls";
import {ObservationEmpty} from "./ObservationEmpty";
import {PersonAvatar} from "./PersonAvatar";

const labels = {name:"人物", latest:"最近提及", events:"頻道事件", videos:"引用影片", channels:"頻道", analysed:"已分析標題"};
type Column = keyof typeof labels;
const minor = "text-xs text-zinc-600 dark:text-zinc-400";
const shortDate = (date: string) => date.slice(5).replace("-", "/");

function RankingTone({tones}: {tones: ToneCounts}) {
    const total = toneTotal(tones);
    if (!total) return <span className={minor}>暫無語氣分析</span>;
    const observed = mediaTones.filter(key => tones[key]);
    return <span className="flex min-w-0 items-center gap-2">
        <span className="min-w-7 text-right font-medium"><span className="mr-1 text-xs font-normal lg:hidden">已分析</span>{count(total)}<span className="sr-only"> 則已分析標題</span></span>
        <span className="min-w-0 grow">
            <span className="mb-1 flex h-1 overflow-hidden rounded-full" aria-hidden="true">
                {observed.map(key => <span key={key} className={toneColors[key]} style={{flex:tones[key]}}/>)}
            </span>
            <span className={"flex flex-wrap gap-x-2 "+minor}>{observed.map(key =>
                <span key={key} className="inline-flex items-center gap-1 whitespace-nowrap"><ToneDot tone={key}/>{key} {count(tones[key])}</span>
            )}</span>
        </span>
    </span>;
}

export function PeopleRanking({data, search, pictures, window}: {window?:DefaultWindow; data: PeopleReport; search: Search; pictures?: Map<string,string>}) {
    const q = first(search.q)?.trim();
    const range = {days:String(data.coverage.days), date:data.coverage.to};
    const sortKey = first(search.sort) || "events";
    const sort = Object.hasOwn(labels, sortKey) ? sortKey as Column : "events";
    const order = first(search.order) || (sort === "name" ? "asc" : "desc");
    const current = {...range, limit:first(search.limit), sort, order};
    const hasTones = data.ranking.some(row => toneTotal(row.tones));
    const columns = "lg:grid-cols-[minmax(10rem,1fr)_5.75rem_6rem_5.5rem_5.5rem_4rem_minmax(14rem,1.25fr)]";
    const header = (key: Column) => {
        const active = sort === key;
        const asc = active ? order === "desc" : key === "name";
        const href = "/people"+queryString({...current, q, sort:key, order:asc?"asc":"desc"})+"#ranking";
        return <Link key={key} prefetch={false} href={href} aria-current={active?"true":undefined}
            aria-label={labels[key]+(active ? (asc?"，目前遞減":"，目前遞增") : "")+"，改為"+(asc?"遞增":"遞減")+"排序"}
            className={"inline-flex min-h-10 items-center gap-1 whitespace-nowrap rounded px-2 hover:underline lg:px-0 "+
                (active?"bg-brand-50 font-semibold text-brand-800 lg:bg-transparent dark:bg-brand-950 dark:text-brand-300 dark:lg:bg-transparent":"")+
                (key==="name"?" lg:pl-9":key==="analysed"?" lg:pl-3":" lg:justify-end")}>
            {labels[key]}<span aria-hidden="true">{active?(order==="desc"?"↓":"↑"):"↕"}</span>
        </Link>;
    };
    // Without any analysis a count of 0 would read as a finding, so recovery comes first.
    const missing = !data.coverage.observedDays;
    const empty = !data.ranking.length && <ObservationEmpty checked={window?.checked} title={q && !missing ? "這段期間找不到符合的人物" : "這段期間暫無人物資料"}
        path="/people" search={search} coverage={data.coverage} source={{kind: "people"}}/>;
    return <>
        {missing && empty}
        <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
            <h2 className="font-semibold">{missing ? "搜尋人物" : <>{q ? "搜尋結果" : "熱門人物"} <span className="text-sm font-normal text-zinc-600 dark:text-zinc-400">· {count(data.total)} 人</span></>}</h2>
            <form method="get" action="/people" role="search" aria-label="搜尋人物" className="flex min-w-0 max-w-full flex-1 flex-wrap items-center justify-end gap-1 sm:flex-none sm:gap-2">
                {Object.entries(current).map(([key,value]) => value && <input key={key} type="hidden" name={key} value={value}/>)}
                <input key={q} name="q" type="search" aria-label="人物姓名" className={ui.input+" w-44 min-w-0 flex-1 max-sm:max-w-44 max-sm:px-2"}
                    maxLength={SEARCH_MAX_LENGTH} defaultValue={q} placeholder="輸入姓名"/>
                <button className={ui.primary+" max-sm:px-3"}>搜尋</button>
                {q && <Link className={ui.link+" text-sm"} prefetch={false} href={"/people"+queryString(current)}>清除</Link>}
            </form>
        </div>
        {missing && <p className={"mt-2 "+minor}>這段期間沒有分析可供搜尋。先送出姓名，切換期間後會保留。</p>}
        {data.ranking.length ? <>
            <ExpandableTabs key={sort+order} label="人物排序" compact current={labels[sort]+(order==="desc"?" ↓":" ↑")} className="mt-1 w-full sm:mt-3 sm:mr-0! lg:p-0!">
                <div className={"flex w-full flex-wrap items-center text-zinc-600 lg:grid lg:gap-x-3 lg:px-3 dark:text-zinc-400 "+columns}>
                    {header("name")}{header("latest")}<span className="hidden text-center lg:block">事件走勢</span>
                    {header("events")}{header("videos")}{header("channels")}{header("analysed")}
                </div>
            </ExpandableTabs>
            <div className={"mt-1.5 flex items-baseline justify-between gap-2 tabular-nums lg:hidden "+minor}>
                <span>人物 · 最近提及</span>
                <span>每日事件數 · {shortDate(data.coverage.from)}{data.coverage.days > 1 && "–"+shortDate(data.coverage.to)}</span>
            </div>
            <ol className="divide-y divide-zinc-200 dark:divide-zinc-800" start={data.offset+1}>
                {data.ranking.map((person,i) => {
                    const rank = data.offset+i+1;
                    const values = person.trend.map(p => p.events);
                    const observed = person.trend.filter(p => p.events != null);
                    const analysed = toneTotal(person.tones);
                    const trendLabel = person.trend.map(p => shortDate(p.date)+" "+(p.events == null ? "缺少資料" : count(p.events)+" 則")).join("、");
                    return <li key={person.name}>
                        <Link href={"/people/"+encodeURIComponent(person.name)+queryString(range)} prefetch={false}
                            aria-label={`${person.name}，最近提及 ${person.latestDate}，${count(person.events)} 則事件，${count(person.videos)} 支引用影片，${count(person.channels)} 個頻道，${analysed ? "已分析 "+count(analysed)+" 則標題" : "尚無標題語氣分析"}，查看人物動向`}
                            className={"group grid min-h-12 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-2 text-sm tabular-nums hover:bg-zinc-50 lg:px-3 lg:py-1.5 dark:hover:bg-zinc-900 "+columns}>
                            <span className="flex min-w-0 items-center gap-2">
                                <span aria-hidden="true" className={"min-w-6 text-right font-medium "+(rank<=3?ui.link:minor)}>{rank}</span>
                                <PersonAvatar name={person.name} src={pictures?.get(person.name)}/>
                                <span className="min-w-0">
                                    <span className="font-semibold group-hover:text-brand-700 group-hover:underline dark:group-hover:text-brand-400">{person.name}</span>
                                    <span className={"block lg:hidden "+minor}>最近提及 {shortDate(person.latestDate)}</span>
                                </span>
                            </span>
                            <time dateTime={person.latestDate} className={"hidden text-right lg:block "+minor}>{shortDate(person.latestDate)}</time>
                            <span className={"mx-auto "+DIRECTION_TEXT[seriesDirection(values)]} role="img" aria-label={"事件走勢 "+trendLabel} title={trendLabel}>
                                {observed.length === 2 ? <span className="grid grid-cols-2 gap-x-3 text-center font-medium">
                                    {observed.map(point => <span key={point.date}>
                                        <span className={"block font-normal "+minor}>{shortDate(point.date)}</span>
                                        {count(point.events)}
                                    </span>)}
                                </span> : <Sparkline values={values} className="h-6 w-20 lg:w-24"/>}
                            </span>
                            <span className="col-span-2 flex flex-wrap items-baseline gap-x-4 pl-8 lg:contents">
                                <span className="text-right"><strong>{count(person.events)}</strong><span className="ml-1 lg:sr-only">頻道事件</span></span>
                                <span className="text-right">{count(person.videos)}<span className="ml-1 lg:sr-only">引用影片</span></span>
                                <span className="text-right">{count(person.channels)}<span className="ml-1 lg:sr-only">頻道</span></span>
                            </span>
                            <span className="col-span-2 min-w-0 pl-8 lg:col-span-1 lg:pl-3">
                                {hasTones ? <RankingTone tones={person.tones}/> : <span className={"hidden lg:inline "+minor}>— 無分析資料</span>}
                            </span>
                        </Link>
                    </li>;
                })}
            </ol>
            {!hasTones && <p className={minor}>本頁人物尚無可核對的標題語氣分析。</p>}
        </> : !missing && empty}
    </>;
}
