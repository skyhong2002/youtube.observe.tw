'use client';

import {useEffect, useState} from 'react';
import {dateTime} from '@/lib/format';

// The current-live query only accepts samples from the preceding hour.
// Cached pages can remain open much longer, even when refresh is enabled.
export function observationAge(value: string | null, now: number) {
    const elapsed = now - Date.parse(value ?? '');
    if (!Number.isFinite(elapsed)) return '觀測時間未記錄，無法確認直播狀態';
    if (elapsed < 3600000) return null;
    const hours = Math.floor(elapsed / 3600000);
    return hours < 24 ? hours + ' 小時前' : Math.floor(hours / 24) + ' 天前';
}

type ObservationTime = {stamp: string | null; requestedAt: string};
function useObservationAge({stamp,requestedAt}:ObservationTime) {
    const [clock, setClock] = useState<number | null>(null);
    useEffect(() => {
        const tick = () => setClock(Date.now());
        tick();
        const id = setInterval(tick, 60000);
        return () => clearInterval(id);
    }, []);
    return observationAge(stamp, clock ?? Date.parse(requestedAt));
}

export function LiveHeading({title,...time}:ObservationTime & {title:string}) {
    const age=useObservationAge(time);
    return <>{age ? '直播觀測紀錄' : title}</>;
}

export function ObservationAge({stamp, requestedAt}:ObservationTime) {
    const age=useObservationAge({stamp,requestedAt});
    if (!age) return null;
    return <p role="status" className="my-2 border-l-2 border-amber-500 pl-3 text-sm leading-relaxed text-amber-900 dark:text-amber-200">
        {stamp && Number.isFinite(Date.parse(stamp))
            ? <>觀測已過期 · {age}（{dateTime(stamp)}）。僅供回顧，無法確認現在是否仍在直播。</>
            : age}
    </p>;
}
