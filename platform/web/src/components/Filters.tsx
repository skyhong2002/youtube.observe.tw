import {AppliedConditions} from './AppliedConditions';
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
export function ReportFilters({
    search,
    mode,
    path,
    channelRanking,
    collection,
}: {
    search: Search;
    mode: "channels" | "videos" | "ai";
    path: string;
    channelRanking?: ChannelRanking;
    collection?: { rows: unknown[]; total: number | null; offset: number; hasNext?: boolean; totalStatus?: string };
}) {
    // channelId is one urt_channel.u_id; channelIds is the independent legacy u_id list.
    const keywordVideos=mode==='videos'&&path.startsWith('/keywords/'),channelVideos=mode==='videos'&&/^\/channels\/\d+\/videos$/.test(path),maxLimit=mode==='videos'?VIDEO_LIST_MAX:200;
    const taxonomyPicker = mode === "channels" || (mode === "videos" && !channelVideos);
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
    // Mode-specific conditions besides taxonomy.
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
        <label className="contents"><span className="sr-only">顯示筆數</span><select className={pill} name="limit" defaultValue={selectedLimit}>{limitOptions}</select></label>
        {hasExtras&&<details className="group min-w-0 max-w-full open:basis-full"><summary className={`${pill} inline-flex cursor-pointer list-none items-center gap-1.5 [&::-webkit-details-marker]:hidden`}>更多條件{extraCount>0 && <span className="rounded-full bg-brand-700 px-1.5 text-xs text-white">{extraCount}</span>}<span aria-hidden="true" className="text-xs group-open:rotate-180">▾</span></summary><div className="mt-2 flex flex-wrap items-end gap-3 rounded-lg [&_input[type=number]]:w-36 bg-zinc-50 p-3 dark:bg-zinc-950/60">{extras}</div></details>}
        <span className="flex">{buttons('inline-flex min-h-10 items-center rounded-full bg-brand-700 px-4 text-sm font-medium text-white hover:bg-brand-800 dark:bg-brand-600')}</span>
    </ReportFilterForm>;
    // One list of everything applied, the search and default order included, in the same words wherever it is shown.
    const query=first(search.q)?.trim();
    const applied=[...(hasExtras&&query?[`搜尋「${query}」`]:[]),
        ...(mode==='videos'&&(!first(search.column)||first(search.column)==='publishedAt')?['依發布時間由新到舊']:[]),...conditions,
        // The pickers beside this line name the chosen categories.
        ...(hasExtras?TAXONOMY:[]).flatMap(([key,label])=>{const ids=[search[key]].flat().join(',').split(',').filter(Boolean);return ids.length?[`${label==='排除'?'排除分類':label==='同時符合'?'同時符合分類':label} ${ids.length} 項`]:[];}),
        ...(hasExtras&&selectedLimit!=='50'?[`顯示 ${selectedLimit} 筆`]:[])];
    // Once a list has a search or another condition, its form folds under them. Chosen categories, a chosen channel and
    // exact windows stay open: their names and times are readable only in the controls themselves.
    const compact=mode==='videos' && collection && !keywordVideos && !exactWindow && !['or','not','tagid',...(channelVideos?[]:['channelId'])].some(present) &&
        // A channel's own list always names its channel, which is not a condition the reader chose.
        (Boolean(query) || conditions.length>(channelVideos?1:0));
    return <>
    {compact ? <details key={formKey} className="group/applied my-2 rounded-xl border border-zinc-200 px-3 dark:border-zinc-700">
        <AppliedConditions>{applied.join(' · ')}</AppliedConditions>{form}
    </details> : form}
    {collection && <p className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm text-zinc-600 dark:text-zinc-400" role="status">
        <strong className="font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
            {collection.total !== null ? `共 ${count(collection.total)} 筆`
                : collection.offset===0 && collection.totalStatus==='not-computed' && collection.hasNext===false
                    ? `本次查詢 ${count(shown)} 筆` : `本頁 ${count(shown)} 筆`}
        </strong>
        {collection.offset > 0 && shown > 0 && <span>本頁第 {count(collection.offset + 1)}–{count(collection.offset + shown)} 筆</span>}
        {activeChannel && requestedChannel && Number(activeChannel)!==Number(requestedChannel) &&
            <span className="basis-full text-amber-900 dark:text-amber-200">以本頁頻道為準。網址另指定的頻道 #{requestedChannel} 未套用。</span>}
        {/* The closed search box above already lists them. */}
        {!compact && applied.length>0 && <span className="text-[13px] [overflow-wrap:anywhere]"><span className="font-semibold">已套用</span> {applied.join(' · ')}</span>}
    </p>}
    </>;
}
