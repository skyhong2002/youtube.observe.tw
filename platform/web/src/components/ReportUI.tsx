import {channelEventDay} from '@/lib/channel-event-recovery';
import {Held} from '@/components/Held';
import {ChannelEventRecovery} from './ChannelEventRecovery';
import {reportLinkPrefetch} from "@/lib/report-contract";
import SectionTabs from './SectionTabs';
import {currentTab} from '@/lib/report-navigation';
import {ChannelArchiveNotice} from './ChannelArchiveNotice';
import Link from 'next/link';
import {invalidQueryRecovery} from '@/lib/invalid-query-recovery';
import type {ReportMeta,Search} from '@/lib/api';
import {dateTime} from '@/lib/format';
import MethodLink from './MethodLink';
import {reportStyle as ui} from '@/lib/report-styles';
import {StatusCard,statusSecondary} from './StatusCard';
/** tag.observe.tw page head: the title, then one line with the update time and the link
 * to 本頁的資料來源與計算方式; descriptions and method notes live in that block (ReportMethod). */
/** `updatedLabel` names what the time is when it is not an observation, e.g. a hand-maintained list's last edit. */
export function Heading({title,eyebrow,meta,method=true,lead,phoneLead=true,updatedLabel='更新於'}:{title:React.ReactNode;eyebrow?:string;meta?:ReportMeta;method?:boolean;lead?:React.ReactNode;/** false drops the lead on phones, gap included. */phoneLead?:boolean;updatedLabel?:string}){
 // As 資料來源與計算方式 promises, a missing stamp is said rather than left out or replaced by the page's own time.
 const updated=meta?.updatedAt?dateTime(meta.updatedAt):null;
 return <header className="mb-1.5 flex flex-wrap items-end justify-between gap-3 border-b border-zinc-200 pb-1.5 sm:mb-4 sm:pb-3 dark:border-zinc-800"><div className="min-w-0 space-y-0.5 sm:space-y-1">{eyebrow&&<p className="text-xs text-zinc-500">{eyebrow}</p>}<h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-pretty [overflow-wrap:anywhere]">{typeof title==='string'?title.split(/(\d{4}-\d{2}-\d{2})/).map((part,i)=>i%2?<span className="whitespace-nowrap" key={i}>{part}</span>:part):title}</h1>{(meta||method||lead)&&<p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[13px] sm:gap-x-3 sm:gap-y-1 sm:text-sm text-zinc-600 dark:text-zinc-400">
    {lead&&<span className={"min-w-0 wrap-anywhere"+(phoneLead?"":" max-sm:hidden")}>{lead}</span>}
    {updated?<span>{updatedLabel} {updated}（台北時間）</span>:meta&&<span>來源更新時間未記錄</span>}
    {method&&<MethodLink className="inline-flex min-h-6 items-center"><span className="sm:hidden">資料來源</span><span className="hidden sm:inline">本頁的資料來源與計算方式</span></MethodLink>}</p>}</div></header>;
}
/** States the reader must see before the data: an archived channel and development data.
 * The envelope's scope warnings are method notes (ReportMethod metaNotes). */
export function DataNotice({meta}:{meta:ReportMeta}){
 return <><ChannelArchiveNotice coverage={meta.coverage}/>{meta.dataset==='fixture'&&<aside className="my-1.5 rounded-md border-l-2 border-amber-500 bg-amber-50 px-2 py-1 text-[13px] sm:my-2 sm:px-3 sm:py-1.5 sm:text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">這是開發驗證資料，非實際 YouTube 觀測結果。</aside>}</>;
}
export function Unavailable({status,title,capacity,rangeHref,path,search}:{path?:string;search?:Search;status:number;title:string;capacity?:boolean;rangeHref?:string}){
 const pending=status===501,invalid=!capacity&&(status===400||status===422),conflict=status===409;
 // Only a read failure gets the retry and the other-pages shortcuts; a bad filter or a source
 // conflict will not recover by reloading.
 const recovery=invalid&&path?invalidQueryRecovery(path,search??{}):null;
 const day=invalid&&path?channelEventDay(path,search??{}):null;
 const failure=!capacity&&!invalid&&!conflict&&!pending;
 return <>{failure&&status>=500&&<span hidden data-report-unavailable="true"/>}<Heading title={title} method={false}/><StatusCard role="status" eyebrow={failure?'暫時無法連線到資料':undefined} shortcuts={failure}
  title={capacity?'All time 範圍超過安全上限':day?'事件連結不完整或無法核對':invalid?'篩選條件無效':conflict?'來源資料無法唯一對應':pending?'這份報表正在移轉':'資料暫時無法讀取'}
  actions={recovery?<><a className={ui.primary} href={recovery.href}>{recovery.action}</a><Link className={statusSecondary} href="/">回到總覽</Link></>:capacity&&rangeHref?<><Link className={ui.primary} href={rangeHref}>改用最近 366 天</Link><Link className={statusSecondary} href="/">回到總覽</Link></>:failure?<><a className={ui.primary} href="">重新讀取這一頁</a><Link className={statusSecondary} href="/">回到總覽</Link></>:<Link className={statusSecondary} href="/">回到總覽</Link>}>
  <p className="m-0">{capacity?'All time 的歷史資料量超過目前安全讀取上限。為避免截斷資料，這次沒有顯示不完整的趨勢。請改用自訂日期範圍；自訂日期最多 366 天。':invalid?recovery?.message??'請檢查日期、頻道與篩選條件後重新查詢。':conflict?'來源名稱對應多筆紀錄，或來源版本已變動。請回到原始來源重新選擇。':pending?'這個新版頁面尚未完成資料與行為驗證；目前不顯示未經驗證的統計。':'這一頁需要的觀測資料目前讀不到，通常幾秒到幾分鐘內就會恢復。無法讀取不代表影片、頻道或觀看數為零。'}</p>
  {day && path && search && <Held>
   <ChannelEventRecovery path={path} search={search} date={day.date}/>
  </Held>}
 </StatusCard></>;
}
/** The default names no control: a caller whose page has filters says so itself. */
export function Empty({title='這個範圍尚無資料',description='未收錄不代表來源沒有發布內容。'}:{title?:string;description?:string}){return <section className="my-4 rounded-lg border border-dashed border-zinc-300 bg-zinc-50 px-4 py-6 text-center dark:bg-zinc-900/60 text-sm text-zinc-600 dark:border-zinc-700 dark:text-zinc-400"><h2 className="text-base font-medium text-zinc-800 dark:text-zinc-200">{title}</h2><p className="mx-auto mt-2 max-w-lg text-pretty leading-relaxed">{description}</p></section>;}
export function Metric({label,value,unit,detail}:{label:string;value:React.ReactNode;unit?:string;detail?:string}){return <div className="rounded-xl border border-zinc-300 bg-white px-4 py-3 dark:border-zinc-800 dark:bg-zinc-900"><div className="text-xs text-zinc-600 dark:text-zinc-400">{label}</div><div className={`mt-1 [overflow-wrap:anywhere] font-semibold tabular-nums leading-tight ${typeof value==='string'&&(value.length>10||/^\d{4}[-/]\d{2}/.test(value))?'text-base':'text-xl'}`}>{value}{unit&&<span className="ml-1 text-sm font-normal text-zinc-500">{unit}</span>}</div>{detail&&<div className="mt-1 text-[13px] leading-snug text-zinc-600 dark:text-zinc-400">{detail}</div>}</div>;}
export function SectionHeading({title,href,label='查看全部 →'}:{title:string;href?:string;label?:string}){return <div className="mb-3 mt-6 flex flex-wrap items-end justify-between gap-3"><h2 className="scroll-mt-20 text-base font-semibold">{title}</h2>{href&&<Link className={'text-sm '+ui.link} href={href} prefetch={reportLinkPrefetch(href)}>{label}</Link>}</div>;}
const reportMenus:Record<string,string>={
    live:'直播報表',channels:'頻道報表',tags:'分類報表',keywords:'關鍵字報表',
    ai:'AI 議題報表',groups:'群組報表',videos:'影片報表',mayor:'選戰報表',
};
/** Same interaction and classes as mother SectionTabs; preserve URL query state in callers. */
export function Tabs({items,active,label=reportMenus[active.split('/')[1]!]??'報表選單'}:{items:{href:string;label:string;active?:boolean}[];active:string;label?:string}){if(!items.length)return null;return <SectionTabs label={label} className="mb-2 sm:mb-4" tabs={items.map(item=>({href:item.href,label:item.label,current:currentTab(item.href,active,item.active)}))}/>;}
export {Pagination} from './Pagination';
