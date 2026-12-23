import Link from 'next/link';
import type {Search} from '@/lib/api';
import {first} from '@/lib/format';
import {queryString} from '@/lib/query-string';
import {reportStyle as ui} from '@/lib/report-styles';

const filters = ['q','column','channelId','channelIds','tagid','or','not','min','from','to','hours','limit','since','until','rankingPool'];

/** Offer independent changes, never automatically widen a research query.
 * An exact ranking window and its source pool are a single evidence scope. */
export function EmptyVideoResults({path,search}:{path:string;search:Search}) {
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
        <div className="mt-3 flex flex-wrap gap-2 empty:hidden">
            {actions.map((item,index)=><Link key={item.label} className={index===0?ui.primary:ui.button} href={item.href} prefetch={false}>{item.label}</Link>)}
            {reset && <Link className={ui.link+' inline-flex min-h-11 items-center px-2'} href={path} prefetch={false}>清除篩選條件</Link>}
        </div>
    </section>;
}
