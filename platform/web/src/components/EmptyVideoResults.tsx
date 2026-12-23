import {Suspense} from 'react';
import {nearbyVideos, nearbyWindow, videoFilters as filters} from '@/lib/video-recovery';
import Link from 'next/link';
import type {Search} from '@/lib/api';
import {first} from '@/lib/format';
import {queryString} from '@/lib/query-string';
import {reportStyle as ui} from '@/lib/report-styles';

async function Nearby({path,search,apiPath,window}:{path:string;search:Search;apiPath:string;window:NonNullable<ReturnType<typeof nearbyWindow>>}) {
    const {api}=await import('@/lib/api');
    const match=await nearbyVideos(api,apiPath,search,window);
    return <div className="mt-3 text-sm" role="status">
        <p className="mb-2 text-zinc-600 dark:text-zinc-300">
            {window.start} 至 {window.end}（台北時間）{match===undefined?'暫時無法核對。':match===null?'也查無符合影片。':
                match.partial?'僅核對首批結果，其他條件不變。':'最接近原日期的結果，其他條件不變。'}
        </p>
        {match && <Link prefetch={false} className={ui.primary} href={path+queryString({...search,from:match.date,to:match.date},filters)}>
            查看 {match.date}（{match.partial?'至少 ':''}{match.count} 支）
        </Link>}
    </div>;
}

/** Offer independent changes, never automatically widen a research query.
 * An exact ranking window and its source pool are a single evidence scope. */
export function EmptyVideoResults({path,search,apiPath}:{path:string;search:Search;apiPath?:string}) {
    const window=apiPath && nearbyWindow(search);
    const has=(key:string)=>Boolean(first(search[key])?.trim());
    const without=(...keys:string[])=>path+queryString(search,filters.filter(key=>!keys.includes(key)));
    const dates=['from','to','hours'];
    const actions = [
        dates.some(has) && {href:without(...dates),label:'不限發布時間'},
        has('min') && {href:without('min'),label:'不限觀看次數'},
        has('q') && {href:without('q'),label:'移除搜尋文字'},
    ].filter(item=>item!==false);
    const reset=filters.some(key=>key!=='limit' && has(key)) && !actions.some(item=>item.href===path);
    return <section className="my-4 rounded-xl border border-dashed border-zinc-300 p-5 dark:border-zinc-700">
        <h2 className="font-semibold">尚無符合條件的影片</h2>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-300">未收錄不代表來源沒有發布影片。{actions.length>0?'選擇一項放寬，其他條件保留。':'可修改上方條件重新查詢。'}</p>
        {window && apiPath && <Suspense fallback={<p role="status">正在核對前後各 7 天的影片…</p>}>
            <Nearby path={path} search={search} apiPath={apiPath} window={window}/>
        </Suspense>}
        <div className="mt-3 flex flex-wrap gap-2 empty:hidden">
            {actions.map((item,index)=><Link key={item.label} className={!window && index===0?ui.primary:ui.button} href={item.href} prefetch={false}>{item.label}</Link>)}
            {reset && <Link className={ui.link+' inline-flex min-h-11 items-center px-2'} href={path} prefetch={false}>清除篩選條件</Link>}
        </div>
    </section>;
}
