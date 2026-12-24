import Link from 'next/link';
import {Suspense} from 'react';
import type {ReportMeta,Search} from '@/lib/api';
import {count,first} from '@/lib/format';
import {queryString} from '@/lib/query-string';
import type {ReportData} from '@/lib/report-contract';
import {familyTabs,liveViewTabs} from '@/lib/report-navigation';
import {hasRows,MAX_RELAXATIONS,relaxedCounts,type Relaxation} from '@/lib/report-recovery';
import {reportStyle as ui} from '@/lib/report-styles';

const box='my-4 rounded-xl border border-dashed border-zinc-300 p-4 text-sm leading-relaxed sm:p-5 dark:border-zinc-700';
const minor='text-zinc-600 dark:text-zinc-300';
const quiet=ui.link+' inline-flex min-h-11 items-center';
const has=(value:Search[string])=>[value].flat().some(item=>item?.trim());

/** The conditions that can empty a live list, each droppable on its own. The dates of /live/continuous
 * only select the history shown beside a stream, so they are never offered as a cause. */
export function liveRelaxations(path:string,search:Search,hours?:string):Relaxation[] {
    const continuous=path==='/live/continuous',q=first(search.q)?.trim();
    const scoped=['tagid','or','not'].some(key=>has(search[key]));
    const items:(Relaxation|false|undefined)[]=[
        continuous&&Number(hours)>1&&{label:'改為超過 1 小時',drop:{hours:'1'}},
        scoped&&{label:continuous?'不限分類':'改看全部頻道',drop:{tagid:undefined,or:undefined,not:undefined}},
        !continuous&&has(search.hours)&&{label:'不限開播時間',drop:{hours:undefined}},
        Boolean(q)&&{label:`移除搜尋「${q}」`,drop:{q:undefined}},
    ];
    return items.filter(item=>!!item).slice(0,MAX_RELAXATIONS);
}

function Options({path,search,items,pending=false}:{path:string;search:Search;items:Relaxation[];pending?:boolean}) {
    const zero=items.filter(item=>item.count===0),open=items.filter(item=>item.count!==0);
    const best=open.find(item=>item.count);
    return <div className="mt-3 space-y-2">
        {pending&&<p role="status" className={minor}>正在核對放寬後的場數…</p>}
        {zero.length>0&&<p className={minor}>已核對：{zero.map(item=>item.label).join('、')}，{zero.length>1?'各自仍是':'仍是'} 0 場。</p>}
        {open.length>0&&<div className="flex flex-wrap gap-2">{open.map(item=>
            <Link key={item.label} className={(item===best?ui.primary:ui.button)+' max-w-full gap-x-2 [overflow-wrap:anywhere]'} prefetch={false}
                href={path+queryString({...search,...item.drop,offset:undefined})}>
                <span>{item.label}</span>{!pending&&<span className="tabular-nums">{item.count?`已核對 ${count(item.count)} 場`:'場數尚未核對'}</span>}
            </Link>)}</div>}
        {!pending&&!best&&<p className="flex flex-wrap gap-x-4">
            <Link className={quiet} href="/live/days" prefetch={false}>看每日直播排行 →</Link>
            <Link className={quiet} href="/live/upcoming" prefetch={false}>看直播預告 →</Link>
        </p>}
    </div>;
}
async function Checked({path,apiPath,search,items}:{path:string;apiPath:string;search:Search;items:Relaxation[]}) {
    const {api}=await import('@/lib/api');
    return <Options path={path} search={search} items={await relaxedCounts(api,apiPath,search,items)}/>;
}
/** No matching stream: name the condition, then offer each single change with the count it was checked to give. */
export function LiveEmpty({path,apiPath,search,hours}:{path:string;apiPath:string;search:Search;hours?:string}) {
    const continuous=path==='/live/continuous',items=liveRelaxations(path,search,hours);
    const scope=continuous?undefined:liveViewTabs(search).channels.find(item=>item.active)?.label;
    return <section className={box}>
        <h2 className="text-base font-semibold">{continuous?`目前沒有持續超過 ${hours||'24'} 小時的直播符合條件`
            :scope&&scope!=='全部頻道'?`「${scope}」範圍目前有 0 場直播觀測`:'目前沒有符合條件的直播觀測'}</h2>
        <p className={'mt-1 '+minor}>
            名單只列最近一小時有觀測的直播，不代表 YouTube 上沒有直播。
            {continuous&&'歷史比較日期只影響峰值欄位，改日期不會增加場數。'}
            {items.length>0&&'可放寬一項，其他條件保留。'}
        </p>
        {items.length ? <Suspense fallback={<Options path={path} search={search} items={items} pending/>}>
            <Checked path={path} apiPath={apiPath} search={search} items={items}/>
        </Suspense> : <Options path={path} search={search} items={items}/>}
    </section>;
}

type LiveCounts={live?:number;days?:number};
function UpcomingLinks({live,days,pending=false}:LiveCounts&{pending?:boolean}) {
    const items=[{href:'/live/current',name:'即時直播',found:live,unit:'場'},{href:'/live/days',name:'每日直播排行',found:days,unit:'部影片'}];
    const zero=items.filter(item=>item.found===0),open=items.filter(item=>item.found!==0),best=open.find(item=>item.found);
    return <div className="mt-3 space-y-2">
        {pending&&<p role="status" className={minor}>正在核對目前可看的直播…</p>}
        {zero.length>0&&<p className={minor}>已核對：{zero.map(item=>`${item.name} 0 ${item.unit}`).join('、')}。</p>}
        {open.length>0&&<div className="flex flex-wrap gap-2">{open.map(item=>
            <Link key={item.href} className={(item===best?ui.primary:ui.button)+' gap-x-2'} href={item.href} prefetch={false}>
                <span>看{item.name}</span>{!pending&&<span className="tabular-nums">{item.found?`已核對 ${count(item.found)} ${item.unit}`:'數量尚未核對'}</span>}
            </Link>)}</div>}
    </div>;
}
async function CheckedUpcoming() {
    const {api}=await import('@/lib/api');
    const total=async(path:string)=>(await relaxedCounts(api,path,{},[{label:path,drop:{}}]))[0]!.count;
    const [live,days]=await Promise.all([total('live/current'),total('live/days')]);
    return <UpcomingLinks live={live} days={days}/>;
}
/** No scheduled broadcast: lead to the lists that do have streams, with the counts they were checked to give. */
export function UpcomingEmpty() {
    return <section className={box}>
        <h2 className="text-base font-semibold">未來七天尚無已收錄的直播預告</h2>
        <p className={'mt-1 '+minor}>未收錄不代表頻道沒有排定直播。可改看目前或近日觀測到的直播。</p>
        <Suspense fallback={<UpcomingLinks pending/>}><CheckedUpcoming/></Suspense>
    </section>;
}

const cloudPath=/^\/(?:tags(?:\/\d+)?|channels\/\d+)\/cloud$/;
/** Both fixed windows of a word cloud are empty, on a page without any date or filter control. */
export const emptyCloud=(path:string,data:ReportData)=>cloudPath.test(path)&&!data.rows.length&&!data.words?.length&&
    Boolean(data.sections?.length)&&data.sections!.every(section=>!section.rows.length);
export const cloudWindow=(key:string|undefined,coverage:ReportMeta['coverage'])=>{
    const days=key==='short'?coverage.days:coverage.longDays;
    return (key==='short'?'短期':'長期')+(typeof days==='number'?`（${days} 天）`:'');
};
function CloudLinks({path,search,coverage,videos}:{path:string;search:Search;coverage:ReportMeta['coverage'];videos?:boolean}) {
    const tabs=familyTabs(path,search,coverage),href=(label:string)=>tabs.find(tab=>tab.label===label)?.href;
    const channel=path.startsWith('/channels/'),name=channel?'這個頻道的影片':path==='/tags/cloud'?'分類影片':'同分類的影片';
    const video=href('影片'),dated=[['逐日','逐日排行'],['趨勢','趨勢']].flatMap(([label,text])=>{const to=href(label!);return to?[{to,text}]:[];});
    return <div className="mt-3 space-y-2">
        <div className="flex flex-wrap gap-2">
            {video&&videos!==false&&<Link className={(videos?ui.primary:ui.button)+' gap-x-2'} href={video} prefetch={false}>
                <span>看{name}</span>{videos&&<span>已核對有影片</span>}</Link>}
            {dated.map(({to,text})=><Link key={to} className={ui.button} href={to} prefetch={false}>改看{text}</Link>)}
        </div>
        <p className={minor}>{videos===false&&`${name}已核對為 0 支。`}{dated.map(item=>item.text).join('與')}可自選日期，尚未核對是否有值。</p>
    </div>;
}
async function CheckedCloud(props:{path:string;search:Search;coverage:ReportMeta['coverage']}) {
    const {api}=await import('@/lib/api');
    const target=new URL(familyTabs(props.path,props.search,props.coverage).find(tab=>tab.label==='影片')!.href,'https://local.invalid');
    return <CloudLinks {...props} videos={await hasRows(api,target.pathname.slice(1),Object.fromEntries(target.searchParams))}/>;
}
export function CloudEmpty({path,search,data,coverage}:{path:string;search:Search;data:ReportData;coverage:ReportMeta['coverage']}) {
    const windows=data.sections!.map(section=>cloudWindow(section.key,coverage));
    const props={path,search,coverage};
    return <section className={box}>
        <h2 className="text-base font-semibold">尚無可顯示的{windows.join('與')}詞彙權重</h2>
        <p className={'mt-1 '+minor}>文字雲的比較期間固定，這頁沒有日期選項。未收錄不代表來源沒有發布內容。</p>
        <Suspense fallback={<CloudLinks {...props}/>}><CheckedCloud {...props}/></Suspense>
    </section>;
}
