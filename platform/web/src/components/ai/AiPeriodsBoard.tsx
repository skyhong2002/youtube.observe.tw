import Link from "next/link";
import {notFound} from "next/navigation";
import SectionTabs from "@/components/SectionTabs";
import TableScroller from "@/components/TableScroller";
import {AI_DAILY_CONDITIONS} from "@/components/AiDailyBoard";
import {ReportMethod} from "@/components/ReportMethod";
import {DataNotice,Heading,Metric,Pagination,Tabs,Unavailable} from "@/components/ReportUI";
import {api,rejectMalformedPayload,type Search} from "@/lib/api";
import {defaultPeriod} from "@/components/people/default-window";
import {WindowNotice} from "@/components/people/WindowNotice";
import {familyTabs} from "@/lib/report-navigation";
import {reportLinkPrefetch} from "@/lib/report-contract";
import {reportStyle as ui} from "@/lib/report-styles";
import {table as cell} from "@/lib/table-styles";
import {aiStack} from "@/lib/ai-table-stack";
import {count} from "@/lib/format";
import {readAiReportPages,withLaterPages} from "@/lib/ai-hours-pages";
import {RECOVERY_BUDGET_MS} from "@/components/people/observation-recovery";
import {pageHref} from "@/lib/ai-hours-board";
import {AiDateEmpty} from "@/components/ai/AiDateControls";
import {aiPeriodsTitle,periodStats,periodTopics,rangeDays,periodMonths,type PeriodTopic} from "@/lib/ai-periods-board";
/** The site filter box (Filters.tsx), without its outer margin inside this stacked column. */
const FORM=ui.form.replace("my-4 ","");

/** The Laravel /ai/periods content and order (condition and month switchers, the filter line,
 * the event count, then the numbered 期間事件 table), drawn with the site's tabs, cards and tables. */
const conditionLabel=(key:string)=>AI_DAILY_CONDITIONS.find(([k])=>k===key)?.[1]??key;
// 最重要人 / 最重要事 carry their own count beside the name, so no two columns are both headed 「次數」.
const COLUMNS=["編號","事件","日期","媒體事件數","影片數","關鍵字數","最重要人（次數）","最重要事（次數）"];
const NUMERIC=new Set([0,3,4,5]);
const none=<span className="text-zinc-400">—</span>;
const unsummarised=<span className="text-xs text-zinc-600 dark:text-zinc-400">見議題頁</span>;
function Top({term,n}:{term:string;n:number|null}){
    return term?<>{term}<span className="ml-1.5 tabular-nums text-zinc-500 dark:text-zinc-400">{count(n)}</span></>:none;
}
// Event titles read like the other AI lists (dark, red on hover), not a column of red links.
const eventLink="font-medium text-zinc-900 hover:text-brand-700 hover:underline dark:text-zinc-100 dark:hover:text-brand-400";
function Row({topic,index,summarised}:{topic:PeriodTopic;index:number;summarised:boolean}){
    const field=(i:number,empty=false)=>({className:(NUMERIC.has(i)?cell.num:cell.cell+" whitespace-nowrap")+" "+aiStack.field+(empty?" "+aiStack.empty:""),"data-label":COLUMNS[i]});
    return <tr className={cell.row+" align-top "+aiStack.row}>
        <td className={cell.num+" text-zinc-500 "+aiStack.index}>{index+1}</td>
        <td className={cell.cell+" min-w-64 "+aiStack.lead}>{topic.href?<Link className={eventLink} href={topic.href} prefetch={reportLinkPrefetch(topic.href)}>{topic.event}</Link>:topic.event}</td>
        <td {...field(2)}><span className="tabular-nums">{topic.date}</span></td>
        <td {...field(3)}>{count(topic.channels)}</td>
        {summarised&&<><td {...field(4)}>{topic.stored?count(topic.videos):unsummarised}</td>
        <td {...field(5)}>{topic.stored?count(topic.keywordCount):unsummarised}</td>
        <td {...field(6,!topic.topPerson)}><Top term={topic.topPerson} n={topic.topPersonCount}/></td>
        <td {...field(7,!topic.topKeyword)}><Top term={topic.topKeyword} n={topic.topKeywordCount}/></td></>}
    </tr>;
}
export async function AiPeriodsBoard({apiPath,path,search,title,filterPath}:{apiPath:string;path:string;search:Search;title:string;family:string;filterPath?:string}){
    const result=await readAiReportPages(apiPath,search);
    if(!result.ok){
        if(result.status===404)notFound();
        return <Unavailable status={result.status} title={title}/>;
    }
    if(!Array.isArray(result.response.data.rows)){rejectMalformedPayload();return <Unavailable status={502} title={title}/>;}
    const view=await defaultPeriod(api,apiPath,search,result.response);
    const {meta,window:{original,checked}}=view;
    search=view.search;
    let data=view.data;
    // The switched period was verified from its first page; list the rest as the default path does.
    // Past the deadline the shorter list is kept, and may be cached for a revalidation period: it is labelled
    // as partial and links to the next page, which serves readers better than failing the whole report.
    if(original&&data.rows.length<(data.total??0)){
        let timer:ReturnType<typeof setTimeout>|undefined;
        const full=await Promise.race([withLaterPages(apiPath,search,view),new Promise<null>(resolve=>{timer=setTimeout(resolve,RECOVERY_BUDGET_MS,null);})]);
        clearTimeout(timer);
        if(full)data=full.data;
    }
    const filter=(key:string)=>{const v=data.filters?.find(f=>f.key===key)?.value;return typeof v==="string"?v:"";};
    const from=filter("from"),to=filter("to"),month=filter("month")||null,condition=filter("condition")||"all",type=filter("type");
    const topics=periodTopics(data.rows),stats=periodStats(topics),days=rangeDays(from,to);
    // Day and summary counts describe the listed topics, so a partial list must not read as the whole period.
    const listed=data.rows.length===data.total?"":"本頁列出的議題中，";
    // Four columns come only from the stored summaries. When no listed topic has one they hold nothing to compare.
    const summarised=stats.stored>0,columns=summarised?COLUMNS:COLUMNS.slice(0,4);
    const scope=condition==="all"?"":`「${conditionLabel(condition)}」條件`;
    return <>
        <Heading title={aiPeriodsTitle({from,to,month},condition)} lead={`${month?`${from} – ${to} · `:""}${count(data.total)} 個事件${type?` · 資料類型 ${type}`:""}`} meta={meta}/>
        <DataNotice meta={meta}/>
        <WindowNotice path={path} noun="議題" original={original} coverage={{from,to}} href={original&&pageHref(path,{},{from:original.from,to:original.to})}/>
        <Tabs items={familyTabs(path,search,meta.coverage)} active={path}/>
        <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-3 max-sm:grid max-sm:grid-cols-2 max-sm:gap-2 max-sm:[&>*]:min-w-0">
                <SectionTabs label="條件" tabs={AI_DAILY_CONDITIONS.map(([key,label])=>({href:pageHref(path,search,{condition:key==="all"?null:key}),label,current:condition===key}))}/>
                <SectionTabs label="月份" tabs={periodMonths({from,to,month}).map(m=>({href:pageHref(path,search,{month:m.month,from:null,to:null}),label:m.month,current:m.current}))}/>
            </div>
            <form key={from+to} className={FORM} method="get" action={filterPath||path}>
                {condition!=="all"&&<input type="hidden" name="condition" value={condition}/>}
                {type&&<input type="hidden" name="type" value={type}/>}
                <label className={ui.label}>開始日期<input className={ui.input} type="date" name="from" defaultValue={from}/></label>
                <label className={ui.label}>結束日期<input className={ui.input} type="date" name="to" defaultValue={to}/></label>
                <button className={ui.primary} type="submit">套用期間</button>
            </form>
            {/* Two zero cards and an empty heading say less than the empty state below. */}
            {data.total!==0&&<><p className="text-sm leading-relaxed tabular-nums sm:hidden"><strong>{count(data.total)} 個事件</strong>，{listed}{count(stats.dates)} / {count(days)} 天有每日議題，{count(stats.stored)} 個有彙整統計。</p>
            <section className="hidden grid-cols-2 gap-3 sm:grid" aria-label="期間統計">
                <Metric label="事件" value={count(data.total)} unit="個" detail={`${listed}${count(stats.dates)} / ${count(days)} 天有每日議題`}/>
                <Metric label="彙整統計" value={count(stats.stored)} unit="個事件" detail={`${listed}其餘 ${count(topics.length-stats.stored)} 個只有原始每日議題`}/>
            </section>
            <h2 className="text-lg font-semibold max-sm:sr-only">期間事件</h2></>}
            {topics.length>0&&!summarised&&<p className="text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">{listed?"本頁列出的":"這段期間的"}事件都沒有彙整統計，因此不列影片數、關鍵字數、最重要人與最重要事。點事件名稱可看該議題引用的影片與關鍵字。</p>}
            {topics.length?<TableScroller label="期間事件表格，可左右捲動">
                <table className={"w-full text-left text-sm "+(summarised?"sm:min-w-[960px] ":"")+aiStack.table}>
                    <thead className={"bg-(--table-head-bg) text-xs text-zinc-600 dark:text-zinc-400 "+aiStack.head}><tr>
                        {columns.map((label,i)=><th key={i} scope="col" className={(NUMERIC.has(i)?cell.num:cell.cell)+" whitespace-nowrap"}>{label}</th>)}
                    </tr></thead>
                    <tbody className={"divide-y divide-zinc-100 dark:divide-zinc-800 "+aiStack.body}>{topics.map((topic,index)=><Row key={index} topic={topic} index={data.offset+index} summarised={summarised}/>)}</tbody>
                </table>
            </TableScroller>
                :data.total===0&&<AiDateEmpty title={`${from} 至 ${to} ${scope}沒有可用的每日 AI 議題`}
                    description={`跨日議題由每日議題彙整而成，這 ${count(days)} 天都沒有可列出的事件。這不代表期間內沒有公共討論。`}
                    checked={checked} query={{kind:"periods",condition,from,to,month,path,search}} kept={`${month?"整月":` ${count(days)} 天`}的查詢範圍${scope&&`與${scope}`}`}>
                    {condition!=="all"&&<Link className={ui.link} href={pageHref(path,search,{condition:null})}>改看全部媒體</Link>}
                    <Link className={ui.link} href={"/ai/days"+(condition==="all"?"":`?condition=${encodeURIComponent(condition)}`)} prefetch={false}>看最新每日議題</Link>
                </AiDateEmpty>}
        </div>
        <Pagination collection={data} search={search} path={path}/>
        <ReportMethod path={path} meta={meta} notes={[
            "事件依日期由新到舊、同日依每日議題順序排列；事件連到該日的議題分析。",
            ...(summarised?["有彙整統計的事件，媒體事件數、影片數、關鍵字數、最重要人與最重要事取自彙整統計。只有原始每日議題的事件，媒體事件數是議題列出的頻道數，影片數與關鍵字數沒有彙整統計，請開啟議題頁查看，最重要人與最重要事顯示「—」。舊版期間報表在這兩欄顯示頻道事件筆數與 0，不是影片數。",
            "最重要人排除「無」；最重要事是排除人物名稱後被提及最多的關鍵字，次數為該詞的記錄數。"]:!topics.length?[]:["媒體事件數是議題列出的頻道數。所列事件都沒有彙整統計，影片數、關鍵字數、最重要人與最重要事請開啟議題頁查看。"]),
            ...(data.notes??[]),
        ]}/>
    </>;
}
