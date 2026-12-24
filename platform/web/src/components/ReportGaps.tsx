import Link from "next/link";
import {cityWindow,mayorDay} from "./mayor-dates";
import {api, type ReportMeta, type Search} from "@/lib/api";
import {dayReport, otherCandidate, otherComparison, otherGroup, otherLive, otherRanking, type Alternative, type CandidateAlternative} from "@/lib/report-recovery";
import {queryString} from "@/lib/query-string";
import {safeReportHref, type ReportData} from "@/lib/report-contract";
import {reportStyle as ui} from "@/lib/report-styles";
import {Trials} from "./Trials";

export const candidateReport = (path:string) =>
    /^\/mayor\/cities\/[^/]+\/people\/[^/]+(?:\/days\/\d{4}-\d{2}-\d{2})?$/.test(path);

export function CandidateDates({path,data,search,recovery,gap=false}:{path:string;data:ReportData;search:Search;recovery?:CandidateAlternative;gap?:boolean}) {
    const date=data.filters?.find(filter=>filter.key==="date")?.value;
    const type=data.filters?.find(filter=>filter.key==="type")?.value;
    const person=path.replace(/\/days\/\d{4}-\d{2}-\d{2}$/,"");
    const week=mayorDay(date,-7), from=mayorDay(date,-29);
    const query={...search,date:undefined,today:undefined,offset:undefined,type};
    const showWeek=week && recovery?.checkedDate!==week;
    const showCity=from && date && !recovery?.city;
    const items=(data.navigation??[]).flatMap(item=>{
        const href=safeReportHref(item.href);
        if (!href) return [];
        const target=href.match(/\/days\/(\d{4}-\d{2}-\d{2})(?:\?|$)/)?.[1];
        return [{href,label:item.label,target}];
    });
    const trial=recovery?.unchecked && !recovery.evidence ? recovery : undefined;
    if (!items.length && !showWeek && !showCity && !trial) return null;
    const links=<>
        {trial && <RangeAction item={trial} label={trial.city?"縣市趨勢":"人物觀測"}/>}
        {items.map(({href,label,target})=><Link key={href} className={ui.button+" flex-wrap gap-x-1.5"} href={href} prefetch={false}>
            {label}{target && <time dateTime={target} className="whitespace-nowrap tabular-nums">{target}</time>}
        </Link>)}
        {showWeek && <Link className={ui.button+" text-center [text-wrap:balance]"} prefetch={false}
            href={person+"/days/"+week+queryString(query)}>
            {recovery?.range===week?"重新查詢":""}上週同日 {week}
        </Link>}
        {showCity && <Link className={ui.button+" text-center [text-wrap:balance]"} prefetch={false}
            href={cityWindow(person.split("/")[3],query,from,date)}>試查 30 天縣市觀測（{from} 至 {date}）</Link>}
    </>;
    return gap ? <Trials label="切換人物觀測日期" summary="其他日期與縣市（未確認有資料）">{links}</Trials>
        : <nav aria-label="切換人物觀測日期" className="my-3 flex flex-wrap gap-2 text-sm">{links}</nav>;
}

export function emptyGroupRanking(data:ReportData) {
    return data.rows.length > 0 && data.rows.length === data.total && data.rows.every(row =>
        row.viewsKnownDays === 0 && row.videosKnownDays === 0 &&
        [row.views, row.viewsMedian, row.videos, row.videosMedian].every(value => value == null));
}


function RangeAction({item,label,secondary=false}:{item:Alternative;label:string;secondary?:boolean}) {
    if (!item.href) return null;
    return <Link className={(item.evidence && !secondary?ui.primary:ui.button)+" max-w-full flex-wrap gap-x-2"}
        href={item.href} prefetch={false}>
        <span>{item.evidence ? label+" · "+item.evidence : item.unchecked?"試查"+label+"（尚未查詢）":"重新查詢"+label}</span>
        <span>{item.range}</span>
    </Link>;
}

function RangeLink({item,label}:{item:Alternative;label:string}) {
    return <div className="min-w-0 space-y-1 text-sm tabular-nums [overflow-wrap:anywhere]">
        <p className="text-zinc-600 dark:text-zinc-300">{item.note}</p>
        {item.unchecked ? <Trials><RangeAction item={item} label={label}/></Trials> : <RangeAction item={item} label={label}/>}
    </div>;
}

function ChannelRecovery({primary,video}:{primary?:Alternative;video:Alternative}) {
    const options=[{item:video,label:"每日直播"}];
    if (primary) {
        const channel={item:primary,label:"頻道排行"};
        if (primary.evidence || !video.evidence) options.unshift(channel);
        else options.push(channel);
    }
    const trials=options.filter(({item})=>item.href && !item.evidence);
    return <div className="space-y-2">
        <div className="min-w-0 space-y-2 tabular-nums [overflow-wrap:anywhere]">
            {!primary?.evidence && !video.evidence && <p className="font-medium">尚未確認其他期間或每日直播有符合條件的峰值。</p>}
            <ul aria-label="直播查詢結果" className="space-y-2">
                {options.map(({item,label})=><li key={label}>
                    <p className="text-zinc-600 dark:text-zinc-300"><strong className="mr-2 font-medium">{label}</strong>{item.note}</p>
                    {item.evidence && (item.peakDay ? <>
                        <p className="my-1 font-semibold">{item.evidence} 人</p>
                        <div className="flex flex-wrap gap-x-3 gap-y-1">
                            <Link className={primary?.evidence?ui.button:ui.primary} href={item.peakDay.href} prefetch={false}>改看 {item.peakDay.date.slice(5).replace("-","/")} 每日直播</Link>
                            {item.range!==item.peakDay.date && <Link className={ui.link+" inline-flex min-h-11 items-center"}
                                href={item.href} prefetch={false}>查看已核對的區間 →</Link>}
                        </div>
                    </> : <div className="mt-1"><RangeAction item={item} label={label}/></div>)}
                </li>)}
            </ul>
        </div>
        {trials.length>0 && <Trials label="其他直播查詢">{trials.map(({item,label})=><RangeAction key={label} item={item} label={label}/>)}</Trials>}
    </div>;
}

export async function reportGap(path:string, data:ReportData, search:Search, coverage:ReportMeta["coverage"], today?:string) {
    if (data.total===0 && !data.rows.length && dayReport(path) &&
        data.sections?.some(s=>s.key==="rank-matrix" && !s.rows.length)) {
        const other=await otherRanking(api,path,search,data);
        if (other) return <div className="my-2 space-y-2 text-sm">
            <p>這段期間沒有可排行的詞彙。每日總量與詞彙排名分開計算，缺值不代表零。</p>
            <RangeLink item={other} label="逐日排行"/>
        </div>;
    }
    if (data.total===0 && !data.rows.length && /^\/live\/(channels|periods|days(?:\/[^/]+)?)$/.test(path)) {
        const result=await otherLive(api,path,search,coverage);
        if (!result) return null;
        const {primary,video}=result;
        return <section className={ui.panel+" my-4 space-y-2 text-sm leading-relaxed"}>
            <h2 className="text-base font-semibold">{video?"沒有符合條件的頻道峰值紀錄":"沒有符合條件的直播影片峰值"}</h2>
            <p className="text-zinc-600 dark:text-zinc-300">{video
                ? "頻道排行只加總日誌中大於零的峰值。每日直播另採影片取樣，影片有值時頻道仍可能缺資料。"
                : "每日與期間排行依影片日誌和有效取樣取峰值。缺少峰值不代表當天沒有直播。"}</p>
            {video ? <ChannelRecovery primary={primary} video={video}/> :
                <div className="flex flex-wrap gap-3">
                    {primary && <RangeLink item={primary} label={path==="/live/periods"?"期間排行":"每日直播"}/>}
                </div>}
        </section>;
    }
    const noTrend=data.series?.length && !data.series.some(s=>s.points.some(p=>Number.isFinite(p.value)));
    if (path==="/tags/compare" && noTrend) {
        const other=await otherComparison(api,path,search,data,today);
        if (!other) return null;
        const {dates,scope}=other, points=data.series![0].points;
        return <section className={ui.panel+" my-4 space-y-3 text-sm leading-relaxed tabular-nums [overflow-wrap:anywhere]"}>
            <div>
                <h2 className="text-base font-semibold">{points[0].time} 至 {points.at(-1)!.time} 沒有可比較的七日數值</h2>
                <p className="mt-1 text-zinc-600 dark:text-zinc-300">
                    {scope?"所選分類":"目前範圍"}在這段日期沒有「{data.series![0].unit}」的每日快取，與選了哪些詞彙無關。缺值不代表零。
                </p>
            </div>
            <RangeLink item={dates} label="詞彙比較"/>
            {scope && <div className="space-y-1">
                <p className="text-zinc-600 dark:text-zinc-300"><strong className="mr-2 font-medium">不限分類</strong>{scope.note}</p>
                <RangeAction item={scope} label="不限分類的比較" secondary={Boolean(dates.evidence)}/>
            </div>}
            {!dates.evidence && !scope?.evidence && <p>可在上方改查其他日期。</p>}
        </section>;
    }
    if (/^\/groups\/[^/]+\/trends$/.test(path) && noTrend) {
        const other=await otherGroup(api,path,search,coverage,data);
        if (other) return <section className={ui.panel+" my-4 space-y-2 text-sm"}>
            <h2 className="text-base font-semibold">所選期間沒有可比較的七日趨勢值</h2>
            <RangeLink item={other} label="群組趨勢"/>
        </section>;
    }
    if (/^\/groups\/[^/]+\/ranking$/.test(path) && emptyGroupRanking(data)) {
        const other=await otherGroup(api,path,search,coverage,data);
        return <section className={ui.panel+" my-4 text-sm leading-relaxed"}>
            <h2 className="text-base font-semibold">{data.total} 組都沒有可比較的數值，無法排名</h2>
            <p className="mt-1 mb-3 text-zinc-600 dark:text-zinc-300">
                觀看次數和影片數都缺少紀錄，不能視為零。明細依群組設定排列，順序不代表名次。
            </p>
            {other ? <RangeLink item={other} label="群組排行"/> : <p>可在上方「篩選條件」更改起訖日期後套用。</p>}
        </section>;
    }
    if (!candidateReport(path) || data.rows.length !== data.total || !data.rows.length ||
        !data.rows.every(row => row.kind === "分類日觀測" &&
            [row.views,row.videos,row.importance,row.change].every(value => value === null))) return null;

    // A real zero or a seven-day observation is useful even when today's rows are blank.
    const metrics = data.metrics;
    if (!metrics?.length || !metrics.some(m => m.label === "本頁來源影片" && m.value === 0) ||
        metrics.some(m => m.label !== "本頁來源影片" && m.value !== null)) return null;
    const date = data.filters?.find(filter => filter.key === "date")?.value || "所選日期";
    const other=await otherCandidate(api,path,search,data);
    const from = mayorDay(date,-6);
    const noWeek = coverage.rollingObservedBuckets === 0;
    const type = data.filters?.find(filter => filter.key === "type");
    const metric = type?.options?.find(option => option.value === type.value)?.label;
    const retry=other?.href && !other.evidence && !other.unchecked ? other : undefined;
    return <section className={ui.panel+" my-4 text-sm leading-relaxed tabular-nums [overflow-wrap:anywhere]"}>
        <div className="min-w-0 space-y-1.5">
            <h2 className="text-base font-semibold">{date} 的 {data.total} 個分類都缺少觀測值</h2>
            <p className="text-zinc-600 dark:text-zinc-300">
                {metric ?? "當日數值"}無法與前一日比較，無法計算七日占比。
                {noWeek && from && "近 7 天也沒有分類紀錄。"}
                本頁來源影片 0 部，缺值不代表沒有人提及。
            </p>
            {!other?.evidence && <p className="font-medium">{other?.miss ?? "尚未確認其他日期有此人的觀測資料。"}</p>}
            <details className="text-zinc-600 dark:text-zinc-300">
                <summary className="w-fit cursor-pointer py-2 font-medium">查詢範圍與結果</summary>
                <ul className="list-disc space-y-1 pl-5">
                    {noWeek && from && <li>已核對 {from} 至 {date}，近 7 天的分類紀錄為 0 / 28 筆。</li>}
                    {other ? other.note.split(/(?<=。)(?=已核對|部分回傳|\d{4}-)/).map(note=><li key={note}>{note}</li>)
                        : <li>尚未查詢其他日期，可試查上週同日或縣市的七日趨勢。</li>}
                </ul>
            </details>
            {(other?.evidence || retry) && <RangeAction item={other!} label={other!.city?"縣市趨勢":"人物觀測"}/>}
        </div>
        <CandidateDates path={path} data={data} search={search} recovery={other} gap/>
    </section>;
}
