import Link from 'next/link';
import type {PeopleCoverage} from '../../../../shared/people';
import {reportStyle as ui} from '@/lib/report-styles';

type Period=Pick<PeopleCoverage,'from'|'to'>;
/** `noun` names what the default period lacks; `href` reopens that period on reports with other date parameters. */
export function WindowNotice({path,original,coverage,noun='分析',href}:{path:string;original?:Period&{days:number};coverage:Period;noun?:string;href?:string}){
    if(!original)return null;
    const lag=(Date.parse(original.to)-Date.parse(coverage.to))/86400000;
    return <aside className="my-1.5 flex flex-wrap items-center justify-between gap-x-2 border-l-2 border-amber-500 bg-amber-50 px-2 py-1 text-[13px] leading-5 sm:my-2 sm:justify-start sm:gap-x-4 sm:px-3 sm:text-sm tabular-nums dark:bg-amber-950/30">
        <span><strong>{lag<0?`較新資料 · 比預設迄日晚 ${-lag} 天`:`歷史資料 · 比預設迄日早 ${lag} 天`}</strong><br/>
            預設期間沒有{noun}<span className={path==="/people"?"max-sm:sr-only":undefined}>，顯示已核對的 {coverage.from} 至 {coverage.to}</span></span>
        <Link prefetch={false} className={ui.link+' inline-flex min-h-11 items-center'}
            href={href??path+'?date='+original.to+'&days='+original.days} title={"預設期間沒有"+noun+"，查看原期間 "+original.from+" 至 "+original.to}><span>查看原期間<span className="max-sm:sr-only"> {original.from} 至 {original.to}</span> →</span></Link>
    </aside>;
}
