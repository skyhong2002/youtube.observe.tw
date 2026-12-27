'use client';

import { useEffect, useState } from 'react';
import type { VideoLaunchData } from '../../../api/src/video-launch-contracts';
import { readPublicResponse } from '@/lib/public-data';
import { reportStyle as ui } from '@/lib/report-styles';
import { validLaunch } from '@/lib/video-launch';
import { VideoLaunch } from './VideoLaunch';

type Result = {data:VideoLaunchData; requestedAt:string} | 'loading' | 'missing' | 'unavailable';

// Run after hydration so a slow comparison cannot delay the cached analytics
// report, or cause its first ISR render to fail. The parent keys this by video ID.
export function LaunchComparison({id}: {id: string}) {
    const [result, setResult] = useState<Result>('loading');
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        const controller = new AbortController();
        const timer = setTimeout(() => {
            controller.abort();
            setResult('unavailable');
        }, 8000);
        async function load(): Promise<Result> {
            const response = await fetch('/api/v1/videos/' + encodeURIComponent(id) + '/launch', {
                credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
                headers: {Accept:'application/json'}, signal: controller.signal,
            });
            const parsed = await readPublicResponse<VideoLaunchData>(response);
            if (!parsed.ok) return parsed.status === 404 ? 'missing' : 'unavailable';
            const data = parsed.response.data;
            return validLaunch(data, id) ? {data,requestedAt:parsed.response.meta.requestedAt} : 'unavailable';
        }
        void load().catch(() => 'unavailable' as const).then(value => {
            clearTimeout(timer);
            if (!controller.signal.aborted) setResult(value);
        });
        return () => { clearTimeout(timer); controller.abort(); };
    }, [id, attempt]);

    if (typeof result !== 'string') return <VideoLaunch {...result}/>;
    return <div className="my-6">
        <h2 className="text-base font-semibold">影片起跑速度</h2>
        <p className={ui.note} role="status">
            {result === 'loading' ? '正在比對同頻道過往影片…' : result === 'missing'
                ? '缺少影片發布紀錄，無法建立同頻道比較。仍可查看下方的原始觀測。'
                : '同頻道比較暫時無法載入。仍可查看下方的原始觀測。'}
        </p>
        {result === 'unavailable' && <button type="button" className={ui.button}
            onClick={() => { setResult('loading'); setAttempt(n => n + 1); }}>重新比對</button>}
    </div>;
}
