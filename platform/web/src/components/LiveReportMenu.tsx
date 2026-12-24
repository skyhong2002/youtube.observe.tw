'use client';

import Link from 'next/link';
import {useRef,useSyncExternalStore} from 'react';
import {reportLinkPrefetch} from '@/lib/report-contract';
import {LiveDisclosure} from './LiveDisclosure';
import {useObservationAge,type ObservationTime} from './ObservationAge';

type Tab = {href:string; label:string; current?:boolean};

function groupFor(tab:Tab){
    const path=tab.href.split('?')[0]!;
    if (/^\/live\/(current|upcoming|walls\/)/.test(path)) return '現在與預告';
    if (/^\/live\/(days|periods|channels|tags|continuous)$/.test(path)) return '歷史排行';
    return '趨勢分析';
}

function Groups({tabs}:{tabs:Tab[]}) {
    return <div className="grid gap-2 rounded-xl bg-zinc-100 p-2 sm:grid-cols-[3fr_5fr_3fr] sm:gap-0 sm:divide-x sm:divide-zinc-300 dark:bg-zinc-900 sm:dark:divide-zinc-700">
        {['現在與預告','歷史排行','趨勢分析'].map(group=>
            <div key={group} className="sm:px-1">
                <p className="px-2 py-1 text-xs font-medium text-zinc-600 dark:text-zinc-300">{group}</p>
                <div className="grid grid-cols-2 gap-1 sm:flex sm:flex-wrap sm:gap-0">
                    {tabs.filter(tab=>groupFor(tab)===group).map(tab=>
                        <Link key={tab.href} href={tab.href} prefetch={reportLinkPrefetch(tab.href)}
                            aria-current={tab.current?'page':undefined}
                            className="flex min-h-11 items-center rounded-md px-2 hover:bg-white aria-[current=page]:bg-white aria-[current=page]:font-semibold aria-[current=page]:text-brand-800 sm:min-h-10 dark:hover:bg-zinc-800 dark:aria-[current=page]:bg-zinc-700 dark:aria-[current=page]:text-brand-200">
                            {tab.label}
                        </Link>)}
                </div>
            </div>)}
    </div>;
}

const desktop = () => window.matchMedia('(min-width: 1024px)');
function subscribe(resize:()=>void) {
    const query=desktop();
    query.addEventListener('change',resize);
    return ()=>query.removeEventListener('change',resize);
}

/** Wide layouts expose every report. The compact disclosure remains usable without scripts.
 * `inline` shares one row with the filters: the caller supplies the row and its spacing. */
/** Once the listed observations are an hour old, the current report is no longer called the latest. */
export function CurrentLiveMenu({tabs,observed}: {tabs:Tab[];observed:ObservationTime}) {
    return <LiveReportMenu inline tabs={agedTabs(tabs,useObservationAge(observed))}/>;
}
export const agedTabs=(tabs:Tab[],age:string|null)=>age?tabs.map(tab=>tab.current?{...tab,label:'最後一次觀測'}:tab):tabs;
export function LiveReportMenu({tabs,inline=false}: {tabs:Tab[];inline?:boolean}) {
    const wide=useSyncExternalStore(subscribe,()=>desktop().matches,()=>false);
    const summary=useRef<HTMLElement>(null);
    const current=tabs.find(t=>t.current);
    return <nav aria-label="直播報表" className={inline?'min-w-0 text-sm':'mb-3 text-sm'}>
      {wide ? <Groups tabs={tabs}/> : inline ? <LiveDisclosure side="start" summary={<span className="min-w-0">
        <span className="block text-xs text-zinc-600 dark:text-zinc-400">直播報表</span>
        <span className="block truncate font-semibold text-brand-800 dark:text-brand-300">{current?.label ?? '選擇報表'}</span>
      </span>}><Groups tabs={tabs}/></LiveDisclosure> : <details className="group/live" onKeyDown={event=>{
        if(event.key==='Escape' && event.currentTarget.open){
            event.currentTarget.open=false;
            summary.current?.focus();
        }
      }}>
        <summary ref={summary}
            className="flex min-h-11 w-full cursor-pointer list-none [&::-webkit-details-marker]:hidden flex-wrap items-center gap-x-3 rounded-lg border border-zinc-300 px-3 text-left dark:border-zinc-700">
            <span className="text-zinc-600 dark:text-zinc-300">直播報表</span>
            <span className="ml-auto font-semibold text-brand-800 dark:text-brand-300">{current?.label ?? '選擇報表'}</span>
            <span aria-hidden="true" className="group-open/live:rotate-180">▾</span>
        </summary>
        <div className="mt-2"><Groups tabs={tabs}/></div>
      </details>}
    </nav>;
}
