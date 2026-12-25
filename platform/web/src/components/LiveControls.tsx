import Link from 'next/link';
import {familyTabs,currentTab,liveScopeLead,liveViewTabs} from '@/lib/report-navigation';
import {first} from '@/lib/format';
import type {ReportMeta,Search} from '@/lib/api';
import {FilterPicker} from './FilterPicker';
import {LiveDisclosure,LiveFilterPanel} from './LiveDisclosure';
import {CurrentLiveMenu,LiveReportMenu} from './LiveReportMenu';
import {ReportFilterForm} from './ReportFilterForm';

const TAXONOMY=[['or','任一分類'],['tagid','同時符合'],['not','排除']] as const;
const MODES=[
    {name:'or',label:'符合任一',description:'頻道有其中任何一個分類就列出。'},
    {name:'tagid',label:'全部符合',description:'頻道要同時有所有選取的分類才列出。'},
];
/** Hours since the stream started; a custom value in the address stays selectable. */
const HOURS=[['','不限'],['6','6 小時內'],['24','24 小時內'],['72','3 天內'],['168','7 天內']];
const present=(value:Search[string])=>Array.isArray(value)?value.some(Boolean):Boolean(value);

/** The applied conditions in words. `short` fits half a phone row; `full` never drops a condition. */
export function liveConditions(search:Search,asOf?:string) {
    const {channels}=liveViewTabs(search);
    const preset=channels.find(item=>item.active)?.label ?? '全部頻道';
    const custom=preset==='自訂分類';
    const scope=custom
        ? TAXONOMY.filter(([key])=>present(search[key])).map(([key,label])=>label+' '+(first(search[key])||'').split(',').filter(Boolean).length+' 項').join('、')
        : preset;
    const query=first(search.q)?.trim(), hours=first(search.hours);
    const start=hours ? (asOf?'截至 '+asOf+' 前 '+hours+' 小時內開播':'開播 '+hours+' 小時內') : '不限開播時間';
    const applied=Number(Boolean(query))+Number(Boolean(hours))+(custom?TAXONOMY.filter(([key])=>present(search[key])).length:Number(preset!=='全部頻道'));
    return {
        full:[query,scope,start].filter(Boolean).join(' · '),
        short:query||hours||custom ? applied+' 項' : preset,
        // A lone preset is already named on the button; anything else needs its own line on phones.
        detailed:Boolean(query||hours||custom),
    };
}

/** Report switcher and filters of /live/current in one row. Both name their current state while closed. */
export function LiveControls({search,path,meta,asOf,listed=false}:{search:Search;path:string;meta:ReportMeta;asOf?:string;/** Rows are shown, so their age decides what the report is called. */listed?:boolean}) {
    const tabs=familyTabs(path,search,meta.coverage).map(tab=>({...tab,current:currentTab(tab.href,path)}));
    const {channels}=liveViewTabs(search);
    const conditions=liveConditions(search,asOf);
    const lead=liveScopeLead(search);
    const hours=first(search.hours)||'';
    const starts=HOURS.some(([value])=>value===hours)?HOURS:[...HOURS,[hours,hours+' 小時內']];
    // Listing more rows changes only `limit`: it must not reset what the reader has typed but not applied.
    const formKey=JSON.stringify([path,{...search,limit:undefined}]);
    const mode=present(search.tagid)?'tagid':'or';
    const pill='min-h-11 rounded-full border border-zinc-300 bg-white px-3.5 text-sm text-zinc-700 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300';
    // Rendered once for each layout, of which only one is displayed; each copy keeps its own field state.
    const panel=()=><>
        <div className="flex flex-wrap gap-x-6 gap-y-2 border-b border-zinc-200 pb-2 dark:border-zinc-700">
            {/* The start time has one control, the select below; two would leave it unclear which applies. */}
            {[{label:'頻道範圍',items:channels}].map(({label,items})=>
                <nav key={label} aria-label={label} className="flex flex-wrap items-center gap-1">
                    <span className="mr-2 text-xs text-zinc-600 max-sm:basis-full dark:text-zinc-400">{label}</span>
                    {items.map(item=><Link key={item.label} href={item.href} prefetch={false}
                        aria-current={item.active?'true':undefined}
                        className="inline-flex min-h-10 items-center rounded-lg px-2.5 hover:bg-zinc-100 aria-current:bg-brand-50 aria-current:font-semibold aria-current:text-brand-800 dark:hover:bg-zinc-800 dark:aria-current:bg-brand-950 dark:aria-current:text-brand-200">{item.label}</Link>)}
                </nav>)}
            {lead && <p className="basis-full text-xs text-zinc-600 lg:hidden dark:text-zinc-400">目前範圍：{lead}</p>}
        </div>
        <ReportFilterForm path={path}>
            {['channelIds','days'].flatMap(key=>[search[key]??[]].flat().map((value,index)=>
                <input key={key+index} type="hidden" name={key} value={value}/>))}
            <input className={pill+' w-full sm:w-64'} type="search" maxLength={100} name="q" aria-label="標題或頻道" placeholder="搜尋標題或頻道" defaultValue={first(search.q)||''}/>
            {present(search.or) && present(search.tagid)
                // An old link may carry both lists; keep them apart rather than drop one.
                ? TAXONOMY.map(([key,label])=><FilterPicker key={key} name={key} label={label} kind="tags" value={search[key]??''} layout="pill"/>)
                : <>
                    <FilterPicker name={mode} label="分類" kind="tags" value={search[mode]??''} layout="pill" modes={MODES}/>
                    <FilterPicker name="not" label="排除" kind="tags" value={search.not??''} layout="pill"/>
                </>}
            <label className="contents"><span className="sr-only">開播時間</span>
                <select className={pill} name="hours" defaultValue={hours}>
                    {starts.map(([value,label])=><option key={value} value={value}>開播：{label}</option>)}
                </select>
            </label>
            <span className="flex items-center gap-3">
                <button type="submit" className="inline-flex min-h-11 items-center rounded-full bg-brand-700 px-4 text-sm font-medium text-white hover:bg-brand-800 dark:bg-brand-600">套用</button>
                <a className="inline-flex min-h-11 min-w-10 items-center justify-center text-zinc-600 underline underline-offset-4 dark:text-zinc-400" href={path}>清除</a>
            </span>
        </ReportFilterForm>
    </>;
    return <div className="mb-1 sm:mb-3">
        {/* `items-start` keeps the closed half its own height beside an open panel. */}
        <div className="grid grid-cols-2 items-start gap-2 lg:grid-cols-1">
            {listed ? <CurrentLiveMenu key={'menu'+formKey} tabs={tabs} observed={{stamp:meta.updatedAt,requestedAt:meta.requestedAt}}/> : <LiveReportMenu inline key={'menu'+formKey} tabs={tabs}/>}
            <LiveDisclosure key={formKey} side="end" className="live-controls lg:hidden [&_form]:mb-0 [&_form]:mt-3" summary={<span className="min-w-0">
                <span className="block text-xs text-zinc-600 dark:text-zinc-400">已套用條件</span>
                <span className="block truncate font-semibold text-zinc-900 dark:text-zinc-100">{conditions.short}</span>
            </span>}>
                {panel()}
            </LiveDisclosure>
            {/* A wide screen has room for the search and categories themselves, so none of them waits behind a press. */}
            <LiveFilterPanel key={'wide'+formKey} className="live-filters hidden rounded-xl border border-zinc-300 px-3 py-2 text-sm lg:block dark:border-zinc-700 [&_form]:mb-0 [&_form]:mt-2">
                {panel()}
                {(conditions.detailed || lead) && <p className="mt-2 leading-normal [overflow-wrap:anywhere]"><span className="font-semibold">已套用</span> {conditions.full}{lead && '（'+lead+'）'}</p>}
            </LiveFilterPanel>
        </div>
        {conditions.detailed && <p className="mt-1.5 text-[13px] leading-normal text-zinc-700 [overflow-wrap:anywhere] lg:hidden dark:text-zinc-300">{conditions.full}</p>}
    </div>;
}
