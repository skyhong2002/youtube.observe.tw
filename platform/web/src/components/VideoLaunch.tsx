'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { LaunchPoint, VideoLaunchData } from '../../../api/src/video-launch-contracts';
import { count } from '@/lib/format';
import { reportStyle as ui } from '@/lib/report-styles';
import { table } from '@/lib/table-styles';
import { ageShift, dayLabel, launchDay, launchLink, possibleAge, taipeiStart, verdict } from '@/lib/video-launch';
import TableScroller from './TableScroller';
import { VideoLaunchChart } from './VideoLaunchChart';

const kinds = {short: '片長 3 分鐘以內', long: '片長超過 3 分鐘', broadcast: '直播／首播', unknown: '類型未明'};
const disclosure = 'cursor-pointer py-3 text-sm font-medium';
const range = (p: LaunchPoint) => p.q1 == null || p.q3 == null ? '—' : count(p.q1) + ' ～ ' + count(p.q3);
const rank = (p: LaunchPoint) => p.percentile == null ? '—' : p.percentile.toFixed(1);

function Share({ href }: { href: string }) {
    const [result, setResult] = useState('');
    async function copy() {
        const url = new URL(href, window.location.origin).href;
        try {
            await navigator.clipboard.writeText(url);
            setResult('copied');
        } catch {
            setResult(url);
        }
    }
    return <div className="max-w-full text-sm">
        <button type="button" className={'inline-flex min-h-11 items-center gap-1.5 ' + ui.link} onClick={copy}>
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                strokeLinecap="round" className="size-4">
                <path d="M10 13a5 5 0 0 0 7 .5l4-4a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7-.5l-4 4a5 5 0 0 0 7 7l2-2"/>
            </svg>複製比較連結
        </button>
        <span role="status">{result === 'copied' ? ' 已複製' : result ? ' 請手動複製' : ''}</span>
        {result && result !== 'copied' && <input className={ui.input + ' block w-full'} readOnly aria-label="比較連結"
            value={result} onFocus={event => event.currentTarget.select()}/>}
    </div>;
}

type LaunchProps = {data: VideoLaunchData; requestedAt?: string};

function Summary({ data, point, requestedAt }: LaunchProps & {point: LaunchPoint}) {
    const {date,state}=launchDay(data,point,requestedAt);
    const { target, peers } = point;
    return <div className="min-w-0 space-y-2 tabular-nums" aria-live="polite" aria-atomic="true">
        <p className="text-sm text-(--muted)">{dayLabel(point.days)} · 累計觀看</p>
        {target && <p className="text-3xl font-semibold text-(--accent) wrap-anywhere">{count(target.views)}
            <span className="ml-1 text-sm font-normal">次</span></p>}
        {!target && data.reason && <p className="text-sm">{date??'觀測日'} {state}。</p>}
        <p className="font-semibold">{verdict(data, point, requestedAt)}</p>
        {target && point.percentile != null && <p className="text-sm">百分等級 {rank(point)} · 高於 {peers.filter(p => p.views < target.views).length} 支，
            與 {peers.filter(p => p.views === target.views).length} 支持平</p>}
        {target && <p className="text-xs leading-relaxed text-(--muted)">
            <time dateTime={target.date}>{target.date}</time> 觀測<br/>
            可能片齡 {possibleAge(target)}（時分秒）
        </p>}
        {!data.reason && <dl className="space-y-1 border-t border-(--line) pt-3 text-sm">
            {[
                ['對照影片', count(peers.length) + ' 支'],
                ['常態區間（中間 50%）', range(point)],
                ['觀看中位數', count(point.median)],
            ].map(([name, value]) => <div key={name} className="flex flex-wrap justify-between gap-x-3">
                <dt className="text-(--muted)">{name}</dt><dd className="font-medium wrap-anywhere">{value}</dd>
            </div>)}
        </dl>}
        {[point.q1, point.median, point.q3].some(n => n != null && !Number.isInteger(n)) &&
            <p className="text-xs text-(--muted)">區間或中位數的小數來自線性內插。</p>}
    </div>;
}

function PeerList({ point }: { point: LaunchPoint }) {
    if (!point.peers.length) return null;
    return <details>
        <summary className={disclosure}>查看{dayLabel(point.days)}對照影片（{point.peers.length} 支）</summary>
        <p className="mb-2 text-xs text-(--muted)">依發布時間由新到舊，時間均為台北時間。點選片名可查看同一時點的分析。</p>
        <ol className="divide-y divide-(--line)">
            {point.peers.map(peer => <li key={peer.id} className="grid gap-x-4 gap-y-1 py-3 text-sm tabular-nums md:grid-cols-[minmax(0,1fr)_auto_auto]">
                <div className="min-w-0">
                    <Link href={launchLink(peer.id, point.days)} prefetch={false} className={ui.link + ' wrap-anywhere'}>
                        {peer.title || peer.id}
                    </Link>
                    <div className="text-xs text-(--muted)">起算 <time dateTime={peer.start}>{taipeiStart(peer.start)}</time></div>
                </div>
                <div>
                    <time dateTime={peer.date}>{peer.date}</time> 觀測
                    <div className="text-xs text-(--muted)">可能片齡 {possibleAge(peer)}</div>
                    {point.target && <div className="text-xs text-(--muted)">{ageShift(point.target, peer)}</div>}
                </div>
                <strong className="md:min-w-28 md:text-right">{count(peer.views)} 次</strong>
            </li>)}
        </ol>
    </details>;
}

function LaunchTable({ data, requestedAt }: LaunchProps) {
    return <details>
        <summary className={disclosure}>查看各時點數值表格</summary>
        <TableScroller label="各時點累計觀看與對照區間，左右捲動查看更多" showScrollHint>
            <table className={'w-full text-left text-sm ' + table.nowrap}>
                <caption className="sr-only">台北曆日累計觀看，常態區間為第 25 至 75 百分位</caption>
                <thead className="bg-(--table-head-bg) text-xs text-(--muted)">
                    <tr><th className={table.leadHead} scope="col">時點</th>
                        {['本片累計觀看', '對照支數', '常態區間', '中位數', '百分等級', '觀測日期', '可能片齡（時分秒）'].map(label =>
                            <th key={label} className={table.num} scope="col">{label}</th>)}
                    </tr>
                </thead>
                <tbody>{data.points.map(p => <tr key={p.days} className={table.row}>
                    <th className={table.lead} scope="row">{dayLabel(p.days)}</th>
                    <td className={table.num}>{p.target ? count(p.target.views) : p.closed ? '無觀測' : launchDay(data,p,requestedAt).state}</td>
                    <td className={table.num}>{count(p.peers.length)}</td>
                    <td className={table.num}>{range(p)}</td>
                    <td className={table.num}>{count(p.median)}</td>
                    <td className={table.num}>{rank(p)}</td>
                    <td className={table.num}>{p.target?.date ?? launchDay(data,p,requestedAt).date ?? '—'}</td>
                    <td className={table.num}>{p.target ? possibleAge(p.target) : '—'}</td>
                </tr>)}</tbody>
            </table>
        </TableScroller>
    </details>;
}

function Method({ data, point }: { data: VideoLaunchData; point: LaunchPoint }) {
    return <details>
        <summary className={disclosure}>如何選片和計算？</summary>
        <ul className="mb-3 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-(--muted)">
            <li>一般影片依本站記錄的發布時間起算，可能是加入上傳清單的時間。依片長分為 3 分鐘以內和超過 3 分鐘，無法判定是否為 Shorts。可辨識的直播和首播合為一組，只依實際開播時間起算，發布時間與預定開播時間都不代替實際開播。</li>
            <li>按本站收錄順序，在本片前後各取同頻道最多 128 支。僅選較早發布且較早起算的同類影片，起算鐘點相差不超過 {point.toleranceHours} 小時，不跨午夜。依發布時間保留最近 60 支。</li>
            <li>本次檢視 {data.scanned} 支，保留 {data.eligible} 支。各日只計入當天有觀測的影片，樣本可能不同。延遲收錄或已移除的影片可能未納入。觀看成長慢的影片較少被採到，常態區間可能偏高。</li>
            <li>每個台北曆日只保留當日最後記錄的累計觀看數。片齡範圍按批次開始日推算，實際採集時刻不明，跨午夜的批次可能稍晚才取得數字。缺值不補零，跨日虛線僅連接已有的觀測。</li>
            <li>至少 {data.minimum} 支才計算常態區間（第 25 至 75 百分位，線性內插）。區間與中位數的小數來自內插。百分等級為觀看數低於本片的比例加上同值比例的一半，再乘以 100。</li>
        </ul>
    </details>;
}

export function VideoLaunch({ data, requestedAt }: LaunchProps) {
    const [hash, setHash] = useState('');
    useEffect(() => {
        const sync = () => setHash(window.location.hash);
        sync();
        // A delayed comparison can arrive after the browser's initial fragment navigation.
        const anchor = data.points.find(p => '#launch-' + p.days === window.location.hash);
        if (anchor) document.getElementById('launch-' + anchor.days)?.scrollIntoView({ block: 'start' });
        window.addEventListener('hashchange', sync);
        window.addEventListener('popstate', sync);
        return () => {
            window.removeEventListener('hashchange', sync);
            window.removeEventListener('popstate', sync);
        };
    }, [data.id]);
    const point = data.points.find(p => '#launch-' + p.days === hash) ?? data.points[0];
    if (!point) return null;
    const link = launchLink(data.id, point.days);
    const start = data.kind === 'broadcast' ? '開播' : '上架';
    return <div className="relative my-6 min-w-0">
        {data.points.map(p => <span key={p.days} id={'launch-' + p.days}
            className="absolute top-0 scroll-mt-20" aria-hidden="true"/>)}
        <div className="flex flex-wrap items-center justify-between gap-x-3">
            <h2 className="text-base font-semibold">影片起跑速度</h2>
            <Share key={link} href={link}/>
        </div>
        <p className="text-sm text-(--muted)">同頻道 · {kinds[data.kind]}
            {data.start && <> · {start} <time dateTime={data.start}>{taipeiStart(data.start)}</time>（台北）</>}
        </p>
        {data.start ? <>
            <p className="mt-2 text-sm">按台北曆日比較。隔日是{start}日的下一天，無法得知滿 24 小時的觀看數。</p>
            <nav aria-label="起跑速度比較時點" className="my-3 flex rounded-lg bg-zinc-100 p-1 text-sm sm:inline-flex dark:bg-zinc-900">
                {data.points.map(p => <a key={p.days} href={'#launch-' + p.days}
                    aria-current={p === point ? 'time' : undefined}
                    className={'flex min-h-11 flex-1 items-center justify-center rounded-md px-1 whitespace-nowrap sm:flex-none sm:px-5 ' +
                        (p === point ? 'bg-white font-semibold text-(--accent) shadow-sm dark:bg-zinc-800' : 'text-(--muted) hover:text-foreground')}
                    onClick={event => {
                        if (event.button || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
                        event.preventDefault();
                        const fragment = event.currentTarget.hash;
                        if (window.location.hash !== fragment) window.history.pushState(null, '', fragment);
                        setHash(fragment);
                    }}>{dayLabel(p.days)}</a>)}
            </nav>
            <div className={ui.panel + ' grid gap-6 lg:has-[figure]:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]'}>
                <Summary point={point} data={data} requestedAt={requestedAt}/>
                <VideoLaunchChart points={data.points} current={point}/>
            </div>
            {data.truncated && <p className="mt-2 text-sm text-(--muted)">已達選片或讀取上限，僅比較部分歷史影片。</p>}
            <div className="mt-2 divide-y divide-(--line) border-b border-(--line)">
                <PeerList point={point}/>
                <LaunchTable data={data} requestedAt={requestedAt}/>
                <Method data={data} point={point}/>
            </div>
        </> : <p className={ui.note}>{verdict(data, point, requestedAt)}</p>}
    </div>;
}
