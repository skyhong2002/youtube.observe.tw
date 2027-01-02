import Link from "next/link";
import {Held} from '@/components/Held';
import {cityWindow,mayorDay} from "./mayor-dates";
import {api, type ReportMeta, type Search} from "@/lib/api";
import {checkedSiblings, dayReport, otherCandidate, otherComparison, otherGroup, otherLive, otherLiveTrend, otherRanking, type Alternative, type CandidateAlternative, type Sibling} from "@/lib/report-recovery";
import {queryString} from "@/lib/query-string";
import {familyTabs} from "@/lib/report-navigation";
import {safeReportHref, type ReportData} from "@/lib/report-contract";
import {reportStyle as ui} from "@/lib/report-styles";
import {Trials} from "./Trials";
import {StoredPeriod} from "./StoredPeriod";
import {storedPeriod} from "@/lib/stored-period";

export const candidateReport = (path:string) =>
    /^\/mayor\/cities\/[^/]+\/people\/[^/]+(?:\/days\/\d{4}-\d{2}-\d{2})?$/.test(path);

export function CandidateDates({path,data,search,recovery,gap=false,unrecorded=false}:{path:string;data:ReportData;search:Search;recovery?:CandidateAlternative;gap?:boolean;/** No category has this metric at all, so a county trend of it is known to be empty. */unrecorded?:boolean}) {
    const date=data.filters?.find(filter=>filter.key==="date")?.value;
    const type=data.filters?.find(filter=>filter.key==="type")?.value;
    const person=path.replace(/\/days\/\d{4}-\d{2}-\d{2}$/,"");
    const week=mayorDay(date,-7), from=mayorDay(date,-29);
    const query={...search,date:undefined,today:undefined,offset:undefined,type};
    const showWeek=week && recovery?.checkedDate!==week;
    const showCity=from && date && !recovery?.city && !unrecorded;
    const items=(data.navigation??[]).flatMap(item=>{
        const href=safeReportHref(item.href);
        if (!href) return [];
        const target=href.match(/\/days\/(\d{4}-\d{2}-\d{2})(?:\?|$)/)?.[1];
        return [{href,label:item.label,target}];
    });
    const trial=recovery?.unchecked && !recovery.evidence && !(unrecorded && recovery.city) ? recovery : undefined;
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
    return gap ? <Trials label="切換人物觀測日期" summary={unrecorded?"其他日期（未確認有資料）":"其他日期與縣市（未確認有資料）"}>{links}</Trials>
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

/** The live trends that can stay without a single value for a whole period. */
export const liveTrend = (path:string) => path==="/live/trends/daily" || /^\/keywords\/[^/]+\/live\/trends$/.test(path);
/** Reports outside the family that answer nearby questions when the whole family is empty. */
const dailyTopics:Sibling={label:"每日議題",href:"/ai/days"};
async function CheckedElsewhere({items}:{items:Sibling[]}) {
    return <Siblings items={await checkedSiblings(api,items)}/>;
}
/** Read only after the page's own periods came back empty, within its own deadline. */
export const Elsewhere=({items}:{items:Sibling[]})=><Held><CheckedElsewhere items={items}/></Held>;
export const mayorElsewhere:Sibling[]=[dailyTopics,{label:"最新影片",href:"/videos"}];
const groupElsewhere:Sibling[]=[{label:"每日直播排行",href:"/live/days"},dailyTopics];
const tabSibling=(path:string,search:Search,coverage:ReportMeta["coverage"],tab:string,label:string):Sibling[]=>{
    const href=familyTabs(path,search,coverage).find(item=>item.label===tab)?.href;
    return href?[{label,href}]:[];
};
/** The remaining empty reports keep their own explanation; this only adds reports checked to have something. */
export function emptyElsewhere(path:string,search:Search,coverage:ReportMeta["coverage"]):Sibling[]|undefined {
    if (path==="/live/tags") return [{label:"每日直播排行",href:"/live/days"},{label:"最新直播觀測",href:"/live/current"}];
    const tag=path.match(/^\/tags\/(\d+)\/live\/videos$/)?.[1];
    // The category list needs a recorded source peak; the daily ranking also counts valid samples.
    const day=typeof coverage.to==="string"?coverage.to:undefined;
    if (tag) return [{label:(day?day+" ":"")+"這個分類的每日直播排行",href:"/live/days"+queryString({tagid:tag,date:day})},...tabSibling(path,search,coverage,"影片","分類影片")];
}
const trendSiblings:Record<"live"|"keywords",Record<string,Omit<Sibling,"href">>>={
    live:{"每日直播排行":{label:"每日直播排行"},"最新觀測排行":{label:"最新直播觀測"}},
    keywords:{"影片":{label:"這個關鍵字的影片"},"群組趨勢":{label:"群組趨勢",trend:true}},
};
const carriesDate=(href:string)=>["date","from","to","days"].some(key=>new URL(href,"https://local.invalid").searchParams.has(key));
function Siblings({items}:{items:Sibling[]}) {
    // Say which period the checks used from the links themselves: some reports take the date, some cannot.
    const dated=items.filter(item=>carriesDate(item.href)).length;
    const none=items.filter(item=>item.known===false),open=items.filter(item=>item.known!==false);
    return <div className="space-y-2 border-t border-zinc-200 pt-3 dark:border-zinc-700">
        <p className="text-zinc-600 dark:text-zinc-300"><strong className="mr-2 font-medium">改看其他報表</strong>
            {dated===items.length?"沿用本頁日期查詢。":dated?"可帶入日期的沿用本頁日期，其餘依預設範圍查詢。":"依各報表的預設範圍查詢。"}
            {none.length>0 && `已核對沒有資料：${none.map(item=>item.label).join("、")}。`}</p>
        {open.length>0 && <nav aria-label="改看其他報表" className="flex flex-wrap gap-2">{open.map(item=>
            <Link key={item.href} className={ui.button+" max-w-full flex-wrap gap-x-2"} href={item.href} prefetch={false}>
                <span>{item.label}</span><span className="font-normal">{item.known?"已核對有資料":"尚未核對"}</span>
            </Link>)}</nav>}
    </div>;
}

/** The same report and conditions over other dates. */
const periodHref=(path:string,search:Search)=>(from:string,to:string)=>
    // The daily live chart leaves out its end date unless asked, and here that date is the last record.
    path+queryString({...search,date:undefined,days:undefined,today:path==="/live/trends/daily"?"1":undefined,offset:undefined,from,to});
/** Whether the stored dates already say where to go, so no unchecked period needs to be offered. */
const settled=(data:ReportData,from:string,to:string)=>{const stored=storedPeriod(data.storedDates,from,to);return stored==="none" || Boolean(stored && !stored.inside);};

export async function reportGap(path:string, data:ReportData, search:Search, coverage:ReportMeta["coverage"], today?:string,
    named?:(report:ReportData)=>ReportData) {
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
    if (noTrend && data.analysis?.unknownTerm) {
        return <section className={ui.panel+" my-4 space-y-2 text-sm leading-relaxed"}>
            <h2 className="text-base font-semibold">這段期間的詞彙表未完整收錄這個關鍵字</h2>
            <p>未收錄或缺少觀測的日期無法計算，空白不代表數值為零。系統每小時檢查新詞彙。</p>
            <Link className={ui.link} href="/vocabulary">查看目前的趨勢詞彙</Link>
        </section>;
    }
    if (liveTrend(path) && noTrend && data.series![0].points.length) {
        const names=trendSiblings[path.startsWith("/keywords/")?"keywords":"live"];
        const items=familyTabs(path,search,coverage).flatMap(tab=>
            Object.hasOwn(names,tab.label) ? [{...names[tab.label],href:tab.href}] : []);
        // Nothing stored at all: another period could only repeat the miss, so none is read or offered.
        const [other,siblings]=await Promise.all([data.storedDates && !data.storedDates.from?undefined:otherLiveTrend(api,path,search,data,today,named),checkedSiblings(api,items)]);
        const points=data.series![0].points, from=points[0].time, to=points.at(-1)!.time;
        return <section className={ui.panel+" my-4 space-y-3 text-sm leading-relaxed tabular-nums [overflow-wrap:anywhere]"}>
            <div>
                <h2 className="text-base font-semibold">{from===to?to:from+" 至 "+to} 沒有直播趨勢值</h2>
                <p className="mt-1 text-zinc-600 dark:text-zinc-300">
                    本期 {data.series!.length} 組 × {points.length} 天，有值 0 筆。缺值不代表零，也不代表當時沒有直播。
                </p>
            </div>
            <StoredPeriod metric={data.series![0].unit??"直播趨勢"} dates={data.storedDates} from={from} to={to} checked={Boolean(other?.evidence)} href={periodHref(path,search)}/>
            {other && (other.evidence || !settled(data,from,to)) && <RangeLink item={other} label="直播趨勢"/>}
            <Siblings items={siblings}/>
        </section>;
    }
    if (path==="/tags/compare" && noTrend) {
        const other=await otherComparison(api,path,search,data,today);
        if (!other) return null;
        const {dates,scope}=other, points=data.series![0].points;
        return <section className={ui.panel+" my-4 space-y-3 text-sm leading-relaxed tabular-nums [overflow-wrap:anywhere]"}>
            <div>
                <h2 className="text-base font-semibold">{points[0].time} 至 {points.at(-1)!.time} 沒有可比較的{data.trend?data.trend.window+" 日":"七日"}數值</h2>
                <p className="mt-1 text-zinc-600 dark:text-zinc-300">
                    {scope?"所選分類":"目前範圍"}在這段日期沒有「{data.series![0].unit}」的每日快取，與選了哪些詞彙無關。缺值不代表零。
                </p>
            </div>
            <StoredPeriod metric={data.series![0].unit??"所選度量"} dates={data.storedDates} from={points[0].time} to={points.at(-1)!.time} checked={Boolean(dates.evidence)} href={periodHref(path,search)}/>
            {(dates.evidence || !settled(data,points[0].time,points.at(-1)!.time)) && <RangeLink item={dates} label="詞彙比較"/>}
            {scope && <div className="space-y-1">
                <p className="text-zinc-600 dark:text-zinc-300"><strong className="mr-2 font-medium">不限分類</strong>{scope.note}</p>
                <RangeAction item={scope} label="不限分類的比較" secondary={Boolean(dates.evidence)}/>
            </div>}
            {!dates.evidence && !scope?.evidence && <>{!settled(data,points[0].time,points.at(-1)!.time) && <p>可在上方改查其他日期。</p>}<Elsewhere items={[...tabSibling(path,search,coverage,"影片","分類影片"),dailyTopics]}/></>}
        </section>;
    }
    if (/^\/keywords\/[^/]+\/groups\/trends$/.test(path) && noTrend && data.series![0].points.length) {
        const points=data.series![0].points, from=points[0].time, to=points.at(-1)!.time;
        return <section className={ui.panel+" my-4 space-y-3 text-sm leading-relaxed tabular-nums"}>
            <div>
                <h2 className="text-base font-semibold">{from===to?to:from+" 至 "+to} 沒有可比較的群組趨勢值</h2>
                <p className="mt-1 text-zinc-600 dark:text-zinc-300">本期 {data.series!.length} 組 × {points.length} 天，有值 0 筆。尚未核對其他期間，缺值不代表零。</p>
            </div>
            <Elsewhere items={[...tabSibling(path,search,coverage,"影片","這個關鍵字的影片"),...tabSibling(path,search,coverage,"逐日","關鍵字逐日排行")]}/>
        </section>;
    }
    if (/^\/tags(?:\/\d+)?\/trends$/.test(path) && noTrend && data.series![0].points.length) {
        const points=data.series![0].points;
        return <section className={ui.panel+" my-4 space-y-3 text-sm leading-relaxed tabular-nums"}>
            <div>
                <h2 className="text-base font-semibold">{points[0].time} 至 {points.at(-1)!.time} 沒有{data.trend?data.trend.window+" 日":"七日"}趨勢值</h2>
                <p className="mt-1 text-zinc-600 dark:text-zinc-300">{data.rows.length>0 && data.rows.every(row=>row.observedDays===0)
                    ? `${points.length} 個時點都缺少每日紀錄。` : `${points.length} 個時點的所選度量都沒有可用值，其他欄位見下方明細。`}{!data.storedDates && "尚未核對其他期間，"}缺值不代表零。</p>
            </div>
            <StoredPeriod metric={data.filters?.find(f=>f.key==="type")?.options?.find(o=>o.value===data.filters?.find(f=>f.key==="type")?.value)?.label??"所選度量"} dates={data.storedDates} from={points[0].time} to={points.at(-1)!.time} href={periodHref(path,search)}/>
            <Elsewhere items={[...tabSibling(path,search,coverage,"影片","分類影片"),...tabSibling(path,search,coverage,"逐日","分類逐日排行")]}/>
        </section>;
    }
    if (/^\/groups\/[^/]+\/trends$/.test(path) && noTrend) {
        const other=await otherGroup(api,path,search,coverage,data);
        if (other) return <section className={ui.panel+" my-4 space-y-2 text-sm"}>
            <h2 className="text-base font-semibold">所選期間沒有可比較的{data.trend?data.trend.window+" 日":"七日"}趨勢值</h2>
            <RangeLink item={other} label="群組趨勢"/>
            {!("evidence" in other && other.evidence) && <Elsewhere items={groupElsewhere}/>}
        </section>;
    }
    if (/^\/groups\/[^/]+\/ranking$/.test(path) && emptyGroupRanking(data)) {
        const other=await otherGroup(api,path,search,coverage,data);
        return <section className={ui.panel+" my-4 text-sm leading-relaxed"}>
            <h2 className="text-base font-semibold">{data.total} 組都沒有可比較的數值，無法排名</h2>
            <p className="mt-1 mb-3 text-zinc-600 dark:text-zinc-300">
                觀看次數和影片數都缺少紀錄，不能視為零。明細依群組設定排列，順序不代表名次。
            </p>
            {other ? <RangeLink item={other} label="群組排行"/> : <p>可在上方「修改條件」更改起訖日期後套用。</p>}
            {!(other && "evidence" in other && other.evidence) && <div className="mt-3"><Elsewhere items={groupElsewhere}/></div>}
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
            {/* Only this metric of the four categories: other dates can still have source videos or another metric. */}
            {data.storedDates?.from===null && <p>四個分類目前都沒有已存的「{metric ?? "所選度量"}」紀錄，其他日期仍可能有來源影片。</p>}
            {!other?.evidence && <p className="font-medium">{other?.miss ?? "尚未確認其他日期有此人的觀測資料。"}</p>}
            <details className="text-zinc-600 dark:text-zinc-300">
                <summary className="w-fit cursor-pointer py-2 font-medium">查詢範圍與結果</summary>
                <ul className="list-disc space-y-1 pl-5">
                    {noWeek && from && <li>已核對 {from} 至 {date}，近 7 天的分類紀錄為 0 / 28 筆。</li>}
                    {other ? other.note.split(/(?<=。)(?=已核對|部分回傳|\d{4}-)/).map(note=><li key={note}>{note}</li>)
                        : <li>尚未查詢其他日期，可試查上週同日{data.storedDates?.from!==null && "或縣市的七日趨勢"}。</li>}
                </ul>
            </details>
            {(other?.evidence || retry) && <RangeAction item={other!} label={other!.city?"縣市趨勢":"人物觀測"}/>}
        </div>
        <CandidateDates path={path} data={data} search={search} recovery={other} gap unrecorded={data.storedDates?.from===null}/>
    </section>;
}
