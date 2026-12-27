'use client';

import { useEffect, useRef, useState } from 'react';
import type { VideoRefreshState, VideoRefreshStatus } from '../../../../shared/video-refresh';
import { accountMessage, commandId } from '@/lib/account-client';
import { count, dateTime } from '@/lib/format';
import { readerFetch } from '@/lib/reader';
import { useSession } from '@/lib/session';

export const videoRefreshLabels: Record<VideoRefreshStatus, string> = {
  pending: '已加入抓取排程，等待下一輪觀看數更新', fetching: '抓取中', updated: '已更新觀看數',
  missing: 'YouTube 未回傳這部影片（可能已刪除或設為私人）', quota: '配額不足，未更新', failed: '本次更新失敗',
  cancelled: '已取消', expired: '等待逾時，未更新',
};
const button = 'inline-flex min-h-11 w-full items-center justify-center rounded-md border px-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto';

/** Administrator-only 「手動加入抓取排程」: queues one statistics refresh for this video on the next
 * scheduled run, polls while it waits, and shows the outcome. Hidden for everyone else. */
export function VideoRefreshControl({ videoId }: { videoId: string }) {
  const admin = useSession()?.user?.role === 'admin';
  const [state, setState] = useState<VideoRefreshState>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [stale, setStale] = useState(false);
  const submission = useRef<string | null>(null);
  const path = `/auth/admin/video-refresh/${videoId}`;
  const request = state?.request;
  const waiting = request?.status === 'pending' || request?.status === 'fetching';

  useEffect(() => {
    if (!admin || busy) return;
    const controller = new AbortController();
    let next: ReturnType<typeof setTimeout>;
    const read = async () => {
      try {
        const result = await readerFetch<VideoRefreshState>(path, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(6000)]) });
        if (!controller.signal.aborted) { setState(result); setStale(false); }
      } catch { /* keep the last known state and say so; a waiting request retries below */ if (!controller.signal.aborted) setStale(true); }
      finally { if (!controller.signal.aborted && waiting) next = setTimeout(read, 15000); }
    };
    void read();
    return () => { controller.abort(); clearTimeout(next); };
  }, [admin, busy, path, waiting]);

  async function mutate(method: 'POST' | 'DELETE') {
    const requestId = method === 'DELETE' ? request?.id : (submission.current ??= commandId());
    if (!requestId) return;
    setBusy(true); setError('');
    try { setState(await readerFetch<VideoRefreshState>(path, { method, body: { requestId } })); setStale(false); submission.current = null; }
    catch (failure) { setError(accountMessage(failure)); }
    finally { setBusy(false); }
  }

  if (!admin || (!state?.eligible && !request)) return null;
  return <section className="my-4 grid gap-3 border-y border-zinc-200 py-3 dark:border-zinc-800" aria-label="管理員：手動加入抓取排程">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-xs font-medium text-zinc-600 dark:text-zinc-400">管理員工具 · 觀看數更新</p>
        <p className="mt-1 text-sm">排入下一次觀看數抓取（通常 1 分鐘內），只抓這部影片一次。</p>
      </div>
      {request?.status === 'pending' ? <button type="button" className={`${button} border-zinc-300 dark:border-zinc-700`} disabled={busy} onClick={() => void mutate('DELETE')}>{busy ? '處理中…' : '取消排程'}</button>
        : state?.eligible && <button type="button" className={`${button} border-red-300 text-red-700 hover:bg-red-50 dark:border-red-800 dark:text-red-300 dark:hover:bg-red-950`} disabled={busy || waiting} onClick={() => void mutate('POST')}>{busy ? '處理中…' : request ? '再次加入抓取排程' : '手動加入抓取排程'}</button>}
    </div>
    {request && <p role="status" className="rounded-md bg-zinc-100 px-3 py-2 text-sm dark:bg-zinc-800">
      {videoRefreshLabels[request.status]}{request.status === 'updated' && request.views !== null && ` · ${count(request.views)} 次觀看`}{request.finishedAt ? ` · ${dateTime(request.finishedAt)}` : ` · 加入於 ${dateTime(request.requestedAt)}`}
      {request.status === 'updated' && <span className="block text-xs text-zinc-600 dark:text-zinc-400">重新整理頁面即可看到新的觀測點。</span>}
    </p>}
    {stale && waiting && <p role="status" className="text-sm text-amber-800 dark:text-amber-200">暫時讀不到最新狀態，以上是先前的結果；會自動再試。</p>}
    {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
  </section>;
}
