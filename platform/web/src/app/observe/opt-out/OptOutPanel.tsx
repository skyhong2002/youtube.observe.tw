'use client';
import { useEffect, useState } from 'react';
import { OPT_OUT_EVENT, readOptOut, writeOptOut } from '@/lib/analytics-consent';

const storage = () => { try { return window.localStorage; } catch { return null; } };
const button = 'inline-flex min-h-11 items-center rounded-md border border-zinc-300 bg-white px-4 text-sm font-medium hover:border-brand-600 hover:text-brand-700 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:border-brand-400 dark:hover:text-brand-400';
const strong = 'font-medium text-zinc-900 dark:text-zinc-100', soft = 'text-zinc-600 dark:text-zinc-400';
export type OptOutState = 'loading' | 'in' | 'out' | 'unavailable' | 'unsaved';
/** The browser-wide privacy signal that already keeps analytics off, named as the page text names it. */
export function privacySignal(nav: { doNotTrack?: string | null; msDoNotTrack?: string | null; globalPrivacyControl?: boolean }, windowDoNotTrack?: string | null) {
  if ([nav.doNotTrack, windowDoNotTrack, nav.msDoNotTrack].some(value => value === '1' || value === 'yes')) return '「不要追蹤」（DNT）';
  return nav.globalPrivacyControl === true ? '全球隱私控制（GPC）' : null;
}

/** One state at a time: disabling is offered only where analytics is not already off by the reader's own choice or blocked storage. */
export function OptOutView({ state, signal, onChoose }: { state: OptOutState; signal: string | null; onChoose: (optedOut: boolean) => void }) {
  if (state === 'loading') return <p role="status">正在讀取此瀏覽器的設定…</p>;
  if (state === 'unavailable') return <>
    <p role="alert" className={strong}>不會載入：此瀏覽器無法儲存設定（可能停用了網站資料儲存），因此本站不會載入 Google Analytics。</p>
    <p className={soft}>現在不需要另外停用。允許儲存網站資料後，可以回到這裡設定。</p>
  </>;
  if (state === 'unsaved') return <>
    <p role="alert">本次瀏覽已停止網站分析，但此瀏覽器未能儲存停用設定（可能是儲存空間已滿），下次造訪時仍可能載入 Google Analytics。</p>
    <button type="button" className={button + ' mt-3'} onClick={() => onChoose(true)}>重試儲存設定</button>
  </>;
  if (state === 'out') return <>
    <p className={strong}>已停用：此瀏覽器不會再載入 Google Analytics。</p>
    <p className={soft}>清除網站資料或改用其他瀏覽器、裝置時，需要重新設定。</p>
    <button type="button" className={button + ' mt-3'} onClick={() => onChoose(false)}>恢復網站分析</button>
    <p className={'mt-3 text-xs ' + soft}>{signal ? `此瀏覽器送出${signal}訊號，恢復後仍不會載入。` : '恢復後，於下次載入公開頁面時生效。'}</p>
  </>;
  if (signal) return <>
    <p className={strong}>不會載入：此瀏覽器送出{signal}訊號，因此本站不會載入 Google Analytics。</p>
    <p className={soft}>這裡沒有另外儲存停用設定。如果日後關閉這項訊號仍要停用，可以先儲存。</p>
    <button type="button" className={button + ' mt-3'} onClick={() => onChoose(true)}>另外儲存停用設定</button>
  </>;
  return <>
    <p className={strong}>目前未停用。公開頁面可能使用 Google Analytics 統計瀏覽情形。</p>
    <p className={soft}>你可以在這裡為此瀏覽器停用。</p>
    <button type="button" className={button + ' mt-3'} onClick={() => onChoose(true)}>停用此瀏覽器的網站分析</button>
  </>;
}

/** The choice lives in this browser's localStorage for youtube.observe.tw only. */
export default function OptOutPanel() {
  const [state, setState] = useState<OptOutState>('loading'), [signal, setSignal] = useState<string | null>(null);
  useEffect(() => {
    setSignal(privacySignal(navigator as Parameters<typeof privacySignal>[0], (window as { doNotTrack?: string | null }).doNotTrack));
    setState(storage() ? readOptOut(storage()) ? 'out' : 'in' : 'unavailable');
  }, []);
  const choose = (optedOut: boolean) => {
    // Stop this document's tracker even if the choice cannot be saved (e.g. a full quota).
    if (optedOut) window.dispatchEvent(new Event(OPT_OUT_EVENT));
    if (!writeOptOut(storage(), optedOut)) { setState(optedOut ? 'unsaved' : 'unavailable'); return; }
    setState(optedOut ? 'out' : 'in');
  };
  return (
    <section aria-live="polite" className="mb-5 rounded-xl border border-zinc-300 bg-white p-5 text-sm leading-7 dark:border-zinc-800 dark:bg-zinc-900">
      <OptOutView state={state} signal={signal} onChoose={choose} />
    </section>
  );
}
