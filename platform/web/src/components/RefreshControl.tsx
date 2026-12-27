"use client";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { shortDateTime } from "@/lib/format";
import { useObservationAge, type ObservationTime } from "./ObservationAge";
/** Live observations re-read every 60 seconds while the tab is visible; a quiet inline control beside the summary. */
export function RefreshControl({observed}:{observed?:ObservationTime} = {}) {
    const age = useObservationAge(observed ?? {stamp:null,requestedAt:""});
    const router = useRouter();
    const [automatic, setAutomatic] = useState(true);
    const [pending, startTransition] = useTransition();
    useEffect(() => {
        if (!automatic) return;
        const interval = setInterval(() => {
            if (document.visibilityState === "visible")
                startTransition(() => router.refresh());
        }, 60000);
        return () => clearInterval(interval);
    }, [automatic, router]);
    return (
        <span className="live-refresh ml-auto inline-flex min-w-0 flex-wrap items-center justify-end gap-x-2 text-xs text-zinc-600 sm:gap-3 dark:text-zinc-400">
            {observed && <FetchedAt age={age} requestedAt={observed.requestedAt}/>}
            <label className="inline-flex min-h-10 cursor-pointer items-center gap-1.5" title="切到其他分頁時暫停，回來後繼續">
                <input type="checkbox" className="accent-brand-700" checked={automatic} onChange={(event) => setAutomatic(event.currentTarget.checked)} />
                <span>每 60 秒檢查<span className="max-sm:sr-only">新資料</span></span>
            </label>
            <button type="button" className="min-h-10 min-w-6 text-brand-700 underline-offset-2 hover:underline disabled:text-zinc-400 dark:text-brand-400" onClick={() => startTransition(() => router.refresh())} disabled={pending}>
                {pending ? "更新中…" : <><span className="max-sm:sr-only">立即</span>更新</>}
            </button>
        </span>
    );
}
/** The API lists only the hour before it is asked, so an expired list means this page has not fetched a newer
 * one since; it says nothing about whether the source stopped. */
export function FetchedAt({age,requestedAt}:{age:string|null;requestedAt:string}) {
    return age ? <span className="tabular-nums max-sm:basis-full max-sm:text-right">本頁資料取得於 {shortDateTime(requestedAt)}，之後未再更新</span> : null;
}
