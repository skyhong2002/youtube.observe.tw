import type { LaunchPoint } from '../../../api/src/video-launch-contracts';
import { compact } from '@/lib/format';
import { launchTicks } from '@/lib/video-launch';

/** Percentage coordinates keep the axes linear at phone widths. Mark widths and type stay in pixels. */
export function VideoLaunchChart({ points, current }: { points: LaunchPoint[]; current: LaunchPoint }) {
    if (points.filter(p => p.target || p.median != null).length < 2) return null;
    const hasPeers = points.some(p => p.median != null);
    const ticks = launchTicks(points);
    const maxDay = Math.max(...points.map(p => p.days));
    const x = (p: LaunchPoint) => (p.days - 0.5) * 100 / maxDay + '%';
    const y = (value: number) => 100 - value * 100 / ticks.at(-1)! + '%';
    return <figure className="min-w-0 text-xs text-(--muted)">
        <figcaption className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-2">
            <strong className="text-sm text-foreground">累計觀看（次）</strong>
            {points.some(p => p.target) && <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-full bg-(--accent)"/>本片
            </span>}
            {hasPeers && <>
                <span className="inline-flex items-center gap-1.5">
                    <span className="h-3 w-4 border-y border-sky-800 bg-sky-100 dark:border-sky-300 dark:bg-sky-900"/>常態區間
                </span>
                <span className="inline-flex items-center gap-1.5"><span className="w-4 border-t-2 border-sky-900 dark:border-sky-200"/>中位數</span>
            </>}
        </figcaption>
        <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 tabular-nums" aria-hidden="true">
            <div className="-my-2 flex flex-col-reverse justify-between text-right leading-4">
                {ticks.map(tick => <span key={tick}>{compact(tick)}</span>)}
            </div>
            <svg width="100%" className="h-40 overflow-visible sm:h-48">
                {ticks.map(tick => <line key={tick} x1="0" x2="100%" y1={y(tick)} y2={y(tick)} stroke="var(--line)"/>)}
                <line x1={x(current)} x2={x(current)} y1="0" y2="100%" stroke="var(--accent)" strokeDasharray="2 4" opacity=".5"/>
                {points.map(p => p.q1 != null && p.q3 != null && p.median != null &&
                    <g key={p.days} className="text-sky-800 dark:text-sky-300">
                        <line x1={x(p)} x2={x(p)} y1={y(p.q1)} y2={y(p.q3)} stroke="currentColor" strokeWidth="16" opacity=".18"/>
                        {[p.q1, p.q3].map((v, i) => <rect key={i} x={x(p)} y={y(v)} width="16" height="1"
                            fill="currentColor" transform="translate(-8,-0.5)"/>)}
                        <rect x={x(p)} y={y(p.median)} width="20" height="3" transform="translate(-10,-1.5)"
                            fill="currentColor" className="text-sky-900 dark:text-sky-200"/>
                    </g>)}
                {points.map((p, i) => {
                    const prev = points[i - 1];
                    if (!p.target || !prev?.target) return null;
                    return <line key={p.days} x1={x(prev)} x2={x(p)} y1={y(prev.target.views)} y2={y(p.target.views)}
                        stroke="var(--accent)" strokeWidth="2" strokeDasharray={p.days - prev.days > 1 ? '5 4' : undefined}/>;
                })}
                {points.map(p => p.target && <circle key={p.days} cx={x(p)} cy={y(p.target.views)}
                    r={current === p ? 6 : 4} fill="var(--accent)" stroke="var(--panel)" strokeWidth="1.5"/>)}
            </svg>
            <div className="relative col-start-2 mt-2 h-5">
                {points.map(p => <span key={p.days} style={{left: x(p)}} className={'absolute -translate-x-1/2 ' +
                    (current === p ? 'font-bold text-(--accent)' : '')}>{p.days}</span>)}
            </div>
        </div>
        <p className="text-right">距起算日的天數</p>
    </figure>;
}
