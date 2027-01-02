'use client';
import { useEffect, useState } from 'react';
import type { TrendAnalysis, TrendProgress } from '../../../shared/keyword-trends';
import { loginHref, useSessionState } from '@/lib/session';
import { reportStyle as ui } from '@/lib/report-styles';

export function TrendRequest({ analysis }: { analysis: TrendAnalysis }) {
    const { session, loading } = useSessionState();
    const [status, setStatus] = useState<TrendProgress>();
    const [error, setError] = useState('');
    const [sending, setSending] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const { kind, group, from, to, revision } = analysis;
    const endpoint = '/auth/keyword-trends?' + new URLSearchParams({ kind, group, from, to, ...(analysis.window?{window:analysis.window}:{}) });
    const maxDays=analysis.window?90:31;
    const tooLong = Date.parse(to) - Date.parse(from) > (maxDays-1) * 86400000;
    useEffect(() => {
        if (tooLong) return;
        const controller = new AbortController();
        let timer: ReturnType<typeof setTimeout>;
        let polls = 0;
        async function check() {
            try {
                const response = await fetch(endpoint, {
                    cache: 'no-store',
                    signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
                });
                if (!response.ok) throw new Error();
                const data: TrendProgress = await response.json();
                if (controller.signal.aborted) return;
                setStatus(data);
                if (data.state === 'ready' && data.revision > revision) {
                    // Explicit bounds select the dynamic report even on a query-free ISR page.
                    const url = new URL(window.location.href);
                    if (url.searchParams.get('analysis') !== String(data.revision)) {
                        url.searchParams.set('analysis', String(data.revision));
                        url.searchParams.set('from', from);
                        url.searchParams.set('to', to);
                        window.location.replace(url.href);
                    }
                } else if (data.state === 'running') {
                    if (++polls < 120) timer = setTimeout(check, 3000);
                    else setError('分析仍在進行，可稍後回來查看。');
                }
            } catch {
                if (!controller.signal.aborted) setError('暫時無法取得分析進度。');
            }
        }
        void check();
        return () => {
            controller.abort();
            clearTimeout(timer);
        };
    }, [attempt, endpoint, from, to, revision, tooLong]);

    async function submit() {
        if (!session?.csrfToken) return;
        setSending(true);
        try {
            const response = await fetch(endpoint, {
                method: 'POST',
                headers: { 'x-csrf-token': session.csrfToken },
                cache: 'no-store',
                signal: AbortSignal.timeout(12000),
            });
            if (!response.ok) {
                setError(
                    response.status === 429
                        ? '已達申請上限或佇列已滿，請稍後再試。'
                        : response.status === 401 || response.status === 403
                          ? '登入已失效，請重新登入。'
                          : '暫時無法申請分析。',
                );
                return;
            }
            setStatus(await response.json());
            setAttempt((a) => a + 1);
        } catch {
            setError('送出逾時，請先確認分析進度。');
        } finally {
            setSending(false);
        }
    }

    const progress = status?.state;
    const retry = () => {
        setError('');
        setAttempt((a) => a + 1);
    };
    return (
        <div className={ui.note + ' flex flex-wrap items-center justify-between gap-3'} role="status">
            {tooLong || progress === 'limited' ? (
                <>背景分析限近一年內，請選擇最多 {maxDays} 天。</>
            ) : error ? (
                <>
                    {error}
                    <button className={ui.button} onClick={retry}>
                        重新查詢
                    </button>
                </>
            ) : !status || sending ? (
                <>正在確認共用分析進度…</>
            ) : progress === 'offline' ? (
                <>
                    背景分析暫停中，請稍後再試。
                    <button className={ui.button} onClick={retry}>
                        重新查詢
                    </button>
                </>
            ) : progress === 'running' ? (
                <>
                    <span>
                        背景分析中，完成後會自動更新。已完成 {status.completed} / {status.total} 天（含窗口回看日期）。
                    </span>
                    <progress className="accent-red-600" value={status.completed} max={status.total} />
                </>
            ) : progress === 'ready' ? (
                <>
                    {analysis.unknownTerm
                        ? '部分或全部日期的詞彙表未收錄這個關鍵字，這些日期會留白。'
                        : '已完成共用分析。0 表示有觀測但數值為零，空白表示缺少觀測。'}
                </>
            ) : (
                <>
                    <span>
                        {progress === 'failed'
                            ? '部分日期分析失敗，請於五分鐘後重試。'
                            : revision
                              ? '目前顯示上次分析。'
                              : '這段期間尚未完成共用分析，目前僅顯示既有統計。'}
                        登入後可申請背景分析，每小時最多 3 次，完成後所有人都能查看。
                    </span>
                    {!loading &&
                        (session?.user ? (
                            <button className={ui.primary} onClick={submit}>
                                申請背景分析
                            </button>
                        ) : session?.enabled ? (
                            <a
                                className={ui.primary}
                                href={loginHref(window.location.pathname + window.location.search)}
                            >
                                登入後申請分析
                            </a>
                        ) : null)}
                </>
            )}
        </div>
    );
}
