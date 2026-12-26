import {withObservationLinks} from '@/lib/observation-links';
import type {Search} from '@/lib/api';
import type {ReportData} from '@/lib/report-contract';
import {matchingEvents} from '@/lib/channel-event-recovery';
import {reportStyle as ui} from '@/lib/report-styles';
import {RECOVERY_BUDGET_MS} from './people/observation-recovery';

export async function ChannelEventRecovery({path,search,date}:{path:string;search:Search;date:string}) {
    if(typeof search.event!=='string'||!search.event.trim())return null;
    let timer:ReturnType<typeof setTimeout>|undefined;
    try{
        const {api}=await import('@/lib/api');
        const result=await Promise.race([
            api<ReportData>(path.slice(1),{date},{optional:true}),
            new Promise<null>(resolve=>{timer=setTimeout(resolve,RECOVERY_BUDGET_MS,null);}),
        ]);
        if(!result?.ok)return null;
        const events=matchingEvents(path,search,withObservationLinks(result.response.data,path).rows);
        if(!events.length)return <p className="mt-3">在這天的首批事件中未找到同名項目，可回到當日清單核對。</p>;
        return <section className="mt-4 text-left text-sm">
            <h3 className="font-semibold">{date} 同名事件</h3>
            <p className="mt-1">請核對來源，以下事件可能與原連結的版本不同。</p>
            <ul className="mt-2 divide-y divide-zinc-200 dark:divide-zinc-700">
                {events.map(({href,source,item,title})=><li key={href}>
                    <a className={ui.link+' flex min-h-11 flex-wrap items-center justify-between gap-x-3 py-2 wrap-anywhere'} href={href}>
                        <strong>{title}</strong><span>來源 #{source} · 第 {Number(item)+1} 則 →</span>
                    </a>
                </li>)}
            </ul>
        </section>;
    }catch{return null;}
    finally{clearTimeout(timer);}
}
