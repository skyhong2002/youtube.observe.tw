import Link from 'next/link';
import type {PeopleCoverage} from '../../../../shared/people';
import {reportStyle as ui} from '@/lib/report-styles';

export function WindowNotice({path,original,coverage}:{path:string;original?:PeopleCoverage;coverage:PeopleCoverage}){
    if(!original)return null;
    const lag=(Date.parse(original.to)-Date.parse(coverage.to))/86400000;
    return <aside className="my-2 flex flex-wrap items-center gap-x-4 border-l-2 border-amber-500 bg-amber-50 px-3 py-1 text-sm leading-relaxed tabular-nums dark:bg-amber-950/30">
        <span><strong>歷史資料 · 比預設迄日早 {lag} 天</strong><br/>
            預設期間沒有分析，顯示已核對的 {coverage.from} 至 {coverage.to}。</span>
        <Link prefetch={false} className={ui.link+' inline-flex min-h-11 items-center'}
            href={path+'?date='+original.to+'&days='+original.days}>查看原期間 {original.from} 至 {original.to} →</Link>
    </aside>;
}
