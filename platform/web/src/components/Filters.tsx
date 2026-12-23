import Link from 'next/link';
import {liveViewTabs} from '@/lib/report-navigation';
import {FilterPicker} from './FilterPicker';
import type {FilterPickerMode} from './FilterPickerInput';
import {reportStyle as ui} from '@/lib/report-styles';
import {VIDEO_LIST_MAX} from '../../../shared/video-listing';
import { CHANNEL_SORTS, type ChannelRanking } from '../../../shared/channel-ranking';
import type { Search } from "@/lib/api";
import { ReportFilterForm } from './ReportFilterForm';
import { listConditions, videoSorts } from '@/lib/list-summary';
import { count, first } from "@/lib/format";

const TAXONOMY:[string,string][]=[["or","任一分類"],["tagid","同時符合"],["not","排除"]];
// One taxonomy picker writes either list: or = any of the chosen tags, tagid = all of them.
const TAXONOMY_MODES:FilterPickerMode[]=[{name:'or',label:'符合任一',description:'頻道有其中任何一個分類就列出。'},{name:'tagid',label:'全部符合',description:'頻道要同時有所有選取的分類才列出。'}];
/** Start-time presets of /live/current (hours since actualStartTime); a custom stored value stays selectable. */
const HOURS:[string,string][]=[["","不限"],["6","6 小時內"],["24","24 小時內"],["72","3 天內"],["168","7 天內"]];
const hourChoices=(current:string)=>HOURS.some(([v])=>v===current)?HOURS:[...HOURS,[current,`${current} 小時內`] as [string,string]];
export function ReportFilters({
    search,
    mode,
    path,
    channelRanking,
    liveAsOf,
    collection,
}: {
    search: Search;
    mode: "live" | "channels" | "videos" | "ai";
    path: string;
    channelRanking?: ChannelRanking;
    liveAsOf?: string;
    collection?: { rows: unknown[]; total: number | null; offset: number; hasNext?: boolean; totalStatus?: string };
}) {
    // channelId is one urt_channel.u_id; channelIds is the independent legacy u_id list.
    const keywordVideos=mode==='videos'&&path.startsWith('/keywords/'),channelVideos=mode==='videos'&&/^\/channels\/\d+\/videos$/.test(path),maxLimit=mode==='videos'?VIDEO_LIST_MAX:200;
    const taxonomyPicker = mode === "channels" || mode === "live" || (mode === "videos" && !channelVideos);
    const exactWindow=mode==='videos'&&!!first(search.since)&&!!first(search.until);
    const requestedLimit = first(search.limit) || "50";
    const selectedLimit = /^\d+$/.test(requestedLimit) && Number(requestedLimit) >= 1 && Number(requestedLimit) <= maxLimit ? requestedLimit : "50";
    const hidden=<>
            {exactWindow&&['since','until','rankingPool'].filter(key=>first(search[key])!==undefined).map(key=><input key={key} type="hidden" name={key} value={first(search[key])}/>)}
            {['tagid','or','not','channelIds','days'].filter(key=>!(taxonomyPicker&&['tagid','or','not'].includes(key))&&!(keywordVideos&&key==='days')).flatMap(key => {
                const value = search[key]; return (Array.isArray(value) ? value : value === undefined ? [] : [value]).map((value,index) => <input key={`${key}-${index}`} type="hidden" name={key} value={value} />);
            })}
            {mode === "ai" && first(search.condition) && <input type="hidden" name="condition" value={first(search.condition)}/>}
    </>;
    const placeholder=mode === "channels" ? "頻道名稱或 YouTube ID" : mode === "videos" ? "影片標題或描述" : "標題或頻道";
    const searchInput=(className:string)=><input className={className} type="search" maxLength={100} name="q" aria-label={placeholder} placeholder={'搜尋'+placeholder} defaultValue={first(search.q) || ""}/>;
    const limitOptions=<>
        {!["20","50","100","200",...(mode==="videos"?["500","1000"]:[])].includes(selectedLimit) && <option value={selectedLimit}>{selectedLimit} 筆</option>}
        <option value="20">20 筆</option><option value="50">50 筆</option><option value="100">100 筆</option><option value="200">200 筆</option>
        {mode==="videos"&&<><option value="500">500 筆</option><option value="1000">1000 筆</option></>}
    </>;
    const hours=first(search.hours)||'';
    // Mode-specific conditions besides taxonomy and the live start window.
    const extras=<>
        {mode === "channels" && channelRanking && (<>
            <label className={ui.label}>排序<select className={ui.input} name="column" defaultValue={channelRanking.column}>{CHANNEL_SORTS.map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
            <label className={ui.label}>{channelRanking.minMetric==='views'?'至少累計觀看':'至少訂閱人數'}<input className={ui.input} name="min" type="number" min="0" max="9007199254740991" defaultValue={channelRanking.min??''} placeholder={channelRanking.scope==='tag'?'預設 0（排除缺值）':'不限'} /></label>
        </>)}
        {mode === "videos" && (<>
            {keywordVideos&&!exactWindow&&<label className={ui.label}>往前日數（另含今天）<input className={ui.input} name="days" type="number" min="1" max="90" defaultValue={first(search.days)||''} placeholder="不限" /></label>}
            <label className={ui.label}>排序<select className={ui.input} name="column" defaultValue={first(search.column)||'publishedAt'}>{videoSorts.map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
            {!exactWindow&&<label className={ui.label}>最近幾小時<input className={ui.input} name="hours" type="number" min="1" max="8760" defaultValue={first(search.hours)||''} placeholder="不限" /></label>}
            <label className={ui.label}>至少觀看數<input className={ui.input} name="min" type="number" min="0" max="9007199254740991" defaultValue={first(search.min)||''} placeholder="不限" /></label>
            {!exactWindow&&<fieldset className="min-w-0 max-sm:basis-full">
            <legend className="mb-1 text-[13px] text-zinc-600 dark:text-zinc-400">發布日期（台北時間，格式依裝置）</legend>
            <div className="grid grid-cols-2 gap-2 max-[360px]:grid-cols-1 [&_input]:min-w-0 [&_input]:px-1.5">
            <label className={ui.label}>開始日期<input className={ui.input} name="from" type="date" defaultValue={first(search.from)||''}/></label>
            <label className={ui.label}>結束日期<input className={ui.input} name="to" type="date" defaultValue={first(search.to)||''}/></label></div></fieldset>}
            {exactWindow&&<p className={ui.label}>保留排行的精確發布時間窗；「清除」後可另選日期。</p>}
            {!channelVideos&&<FilterPicker name="channelId" label="指定頻道" kind="channels" value={search.channelId??''} multiple={false}/>}
        </>)}
    </>;
    const hasExtras=mode==='channels'||mode==='videos';
    const buttons=(primary:string)=><span className="flex items-center gap-3"><button className={primary} type="submit">套用</button><a className="inline-flex min-h-10 min-w-10 items-center justify-center text-sm text-zinc-600 underline underline-offset-4 dark:text-zinc-400" href={path}>清除</a></span>;
    if(mode==='ai')return <form key={JSON.stringify([path,search])} className={ui.form} action={path} method="get">{hidden}<label className={ui.label}>分析日期<input className={ui.input} type="date" name="date" defaultValue={first(search.date) || ""}/></label><span className="flex gap-3"><button className={ui.primary} type="submit">套用篩選</button><a className={ui.button} href={path}>清除</a></span></form>;
    const formKey=JSON.stringify([path,search]);
    const present=(key:string)=>{const value=search[key];return Array.isArray(value)?value.some(v=>v!==''):value!==undefined&&value!=='';};
    // One row of pills (chosen 2026-10-24); the live list scrolls for more rows, so only the other lists keep a row count.
    const pill='min-h-10 rounded-full border border-zinc-300 bg-white px-3.5 text-sm text-zinc-700 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300';
    const conditions = hasExtras ? listConditions(search,channelRanking,path) : [];
    const extraCount = channelRanking
        ? Number(channelRanking.column !== (channelRanking.scope==='tag'?'view_month':'view_week')) +
          Number(channelRanking.min !== (channelRanking.scope==='tag'?0:null))
        : ['column','min','from','to','hours',...(keywordVideos?['days']:[]),...(channelVideos?[]:['channelId'])].filter(key=>present(key) && !(key==='column'&&first(search.column)==='publishedAt')).length;
    const requestedChannel = first(search.channelId);
    const activeChannel = channelVideos ? path.split('/')[2] : undefined;
    const shown = collection?.rows.length ?? 0;
    const form = <ReportFilterForm key={formKey} path={path}>
        {hidden}
        {searchInput(`${pill} w-full sm:w-64`)}
        {taxonomyPicker&&(present('or')&&present('tagid')
            // A legacy link may carry both lists; keep them apart rather than drop one.
            ?TAXONOMY.map(([key,short])=><FilterPicker key={key} name={key} label={short} kind="tags" value={search[key]??''} layout="pill"/>)
            :<><FilterPicker name={present('tagid')?'tagid':'or'} label="分類" kind="tags" value={search[present('tagid')?'tagid':'or']??''} layout="pill" modes={TAXONOMY_MODES}/><FilterPicker name="not" label="排除" kind="tags" value={search.not??''} layout="pill"/></>)}
        {mode==='live'&&<label className="contents"><span className="sr-only">開播時間</span><select className={`${pill} ${hours?'border-brand-700 bg-brand-50 text-brand-800 dark:bg-brand-950 dark:text-brand-300':''}`} name="hours" defaultValue={hours}>{hourChoices(hours).map(([value,label])=><option key={value} value={value}>{value?`開播：${label}`:'開播：不限'}</option>)}</select></label>}
        {mode!=='live'&&<label className="contents"><span className="sr-only">顯示筆數</span><select className={pill} name="limit" defaultValue={selectedLimit}>{limitOptions}</select></label>}
        {hasExtras&&<details className="group min-w-0 max-w-full open:basis-full"><summary className={`${pill} inline-flex cursor-pointer list-none items-center gap-1.5 [&::-webkit-details-marker]:hidden`}>更多條件{extraCount>0 && <span className="rounded-full bg-brand-700 px-1.5 text-xs text-white">{extraCount}</span>}<span aria-hidden="true" className="text-xs group-open:rotate-180">▾</span></summary><div className="mt-2 flex flex-wrap items-end gap-3 rounded-lg [&_input[type=number]]:w-36 bg-zinc-50 p-3 dark:bg-zinc-950/60">{extras}</div></details>}
        <span className="flex">{buttons('inline-flex min-h-10 items-center rounded-full bg-brand-700 px-4 text-sm font-medium text-white hover:bg-brand-800 dark:bg-brand-600')}</span>
    </ReportFilterForm>;
    if(mode==='live') {
        const {channels, windows} = liveViewTabs(search);
        const scope = TAXONOMY.filter(([key])=>present(key)).map(([key,label])=>label+' '+(first(search[key])||'').split(',').length+' 項');
        const preset = channels.find(item=>item.active)?.label;
        const summary = [first(search.q), preset==='自訂分類'?scope.join('、'):preset, hours?(liveAsOf?'截至 '+liveAsOf+' 前 '+hours+' 小時內開播':'開播 '+hours+' 小時內'):'不限開播時間'].filter(Boolean).join(' · ');
        return <details key={formKey} className="live-controls group mb-3 rounded-xl border border-zinc-300 px-3 text-sm dark:border-zinc-700">
            <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 py-2 [&::-webkit-details-marker]:hidden">
                <span className="shrink-0 font-semibold text-brand-700 dark:text-brand-300">篩選條件</span>
                <span className="min-w-0 text-zinc-600 [overflow-wrap:anywhere] dark:text-zinc-300">{summary||'搜尋、分類與開播時間'}</span>
                <span aria-hidden="true" className="ml-auto group-open:rotate-180">▾</span>
            </summary>
            <div className="mb-3 flex flex-wrap gap-x-6 gap-y-2 border-y border-zinc-200 py-2 dark:border-zinc-700">
                {[{label:'頻道範圍',items:channels},{label:'開播時間',items:windows}].map(({label,items})=>
                    <nav key={label} aria-label={label} className="flex flex-wrap items-center gap-1">
                        <span className="mr-2 text-xs text-zinc-600 dark:text-zinc-400">{label}</span>
                        {items.map(item=><Link key={item.label} href={item.href} prefetch={false}
                            aria-current={item.active?'true':undefined}
                            className="inline-flex min-h-10 items-center rounded-lg px-2.5 hover:bg-zinc-100 aria-current:bg-brand-50 aria-current:font-semibold aria-current:text-brand-800 dark:hover:bg-zinc-800 dark:aria-current:bg-brand-950 dark:aria-current:text-brand-200">{item.label}</Link>)}
                    </nav>)}
            </div>
            {form}
        </details>;
    }
    // Keep taxonomy names and exact windows visible in their original controls.
    const compactQuery=mode==='videos' && collection && !keywordVideos && !exactWindow &&
        !['or','not','tagid'].some(present) && first(search.q)?.trim();
    return <>
    {compactQuery ? <details key={formKey} className="group/query my-2 rounded-xl border border-zinc-200 px-3 dark:border-zinc-700">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 py-2 text-sm [&::-webkit-details-marker]:hidden">
            <span className="wrap-anywhere font-medium">搜尋「{compactQuery}」</span>
            <span className="shrink-0 text-brand-700 dark:text-brand-300"><span className="group-open/query:hidden">修改條件 ▾</span><span className="hidden group-open/query:inline">收合條件 ▴</span></span>
        </summary>{form}
    </details> : form}
    {collection && <p className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm text-zinc-600 dark:text-zinc-400" role="status">
        <strong className="font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
            {collection.total !== null ? `共 ${count(collection.total)} 筆`
                : collection.offset===0 && collection.totalStatus==='not-computed' && collection.hasNext===false
                    ? `本次查詢 ${count(shown)} 筆` : `本頁 ${count(shown)} 筆`}
        </strong>
        {collection.offset > 0 && shown > 0 && <span>本頁第 {count(collection.offset + 1)}–{count(collection.offset + shown)} 筆</span>}
        {mode==='videos' && (!first(search.column)||first(search.column)==='publishedAt') && <span className="text-[13px]">依發布時間由新到舊</span>}
        {activeChannel && requestedChannel && Number(activeChannel)!==Number(requestedChannel) &&
            <span className="basis-full text-amber-900 dark:text-amber-200">以本頁頻道為準。網址另指定的頻道 #{requestedChannel} 未套用。</span>}
        {conditions.map(value => <span className="text-[13px] [overflow-wrap:anywhere]" key={value}>{value}</span>)}
    </p>}
    </>;
}
