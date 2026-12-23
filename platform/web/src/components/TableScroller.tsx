'use client';

import { type ReactNode, useEffect, useRef, useState } from 'react';
import {TableScrollHint} from './TableScrollHint';
import {channelScrollStops, channelScrollTarget} from '@/lib/channel-scroll';
import {followTableHeader} from '@/lib/table-header-follow';

type ScrollX = 'none' | 'start' | 'middle' | 'end';

/**
 * Horizontal scroll container for wide tables. Marks where the table is
 * scrolled to (data-scroll-x) so the sticky lead column can cast a shadow and
 * the right edge fades while more columns are hidden. `card` draws the usual
 * rounded border and switches the colour tokens to the card tone.
 *
 * The header row follows the page down a long table. CSS sticky cannot do it
 * (a sideways scroller is a vertical scroll container too), so the header is
 * translated from its actual viewport position on each scroll frame. This
 * avoids differences in scroll-timeline range support and browser zoom. */
export default function TableScroller({
  children,
  card = false,
  label = '可左右捲動的表格',
  className = '',
  footer,
  startAtEnd = false,
  dateColumns = false,
  channelColumns = false,
  showMobileScrollHint = false,
  showScrollHint = false,
}: {
  children: ReactNode;
  card?: boolean;
  label?: string;
  className?: string;
  /** Rendered inside the card below the scrolling area, e.g. a "show more" link. */
  footer?: ReactNode;
  /** Open scrolled to the right edge, for time axes whose newest columns are last. */
  startAtEnd?: boolean;
  /** Rank matrices reserve one sticky rank column and snap to whole days on phones. */
  dateColumns?: boolean;
  /** Align the channel comparison's variable-width metrics beside the sticky name. */
  channelColumns?: boolean;
  /** Opt-in explanation for wide comparison reports; only after overflow is measured. */
  showMobileScrollHint?: boolean;
  /** Show measured overflow guidance on desktop too, for wide reports. */
  showScrollHint?: boolean;
}) {
  const ref = useRef<HTMLElement>(null);
  const channelStops = useRef<number[]>([]);
  const channelPinned = useRef(0);
  const [scroll, setScroll] = useState<ScrollX>();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Start on the newest day even if the table is initially hidden.
    // A reader who moved to an earlier date keeps their position on resize.
    let followEnd = startAtEnd;
    const update = () => {
      const max = el.scrollWidth - el.clientWidth;
      followEnd = startAtEnd && el.scrollLeft >= max - 1;
      setScroll(max <= 1 ? 'none' : el.scrollLeft <= 1 ? 'start' : el.scrollLeft >= max - 1 ? 'end' : 'middle');
    };
    const measure = () => {
      if (channelColumns) {
        const [lead = 0, ...widths] = Array.from(el.querySelectorAll('thead th'), th => th.getBoundingClientRect().width);
        // The active sort column is part of the frozen area on desktop.
        // Phones show its value inside the name cell instead.
        const sorted = el.querySelector('thead .channel-sort');
        const fixed = sorted && getComputedStyle(sorted).position === 'sticky' ? widths.shift() ?? 0 : 0;
        channelPinned.current = lead + fixed;
        channelStops.current = channelScrollStops(widths, el.clientWidth - channelPinned.current);
        el.style.setProperty('--channel-pinned', `${channelPinned.current}px`);
        el.style.setProperty('--channel-lead', `${lead}px`);
        el.style.setProperty('--channel-end', `${channelStops.current.at(-1)}px`);
      }
      if (followEnd) el.scrollLeft = el.scrollWidth;
      update();
    };
    measure();
    el.addEventListener('scroll', update, { passive: true });
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    if (channelColumns) el.querySelectorAll('thead th').forEach(th => observer.observe(th));
    return () => {
      el.removeEventListener('scroll', update);
      observer.disconnect();
    };
  }, [startAtEnd, channelColumns]);
  useEffect(() => {
    const el = ref.current;
    if (el) return followTableHeader(el);
  }, []);
  const move = (direction: number) => {
    const el = ref.current;
    if (!el) return;
    if (dateColumns) {
      const width = el.querySelector('thead th:nth-child(2)')?.getBoundingClientRect().width;
      if (width && getComputedStyle(el).scrollSnapType !== 'none') {
        el.scrollLeft = (Math.round(el.scrollLeft / width) + direction) * width;
        return;
      }
    }
    const pinned = el.querySelector('.table-lead')?.getBoundingClientRect().width ?? 0;
    if (channelColumns) {
      el.scrollLeft = channelScrollTarget(channelStops.current, el.scrollLeft, el.clientWidth - channelPinned.current, direction);
      return;
    }
    el.scrollBy({left: direction * Math.max(48, el.clientWidth - pinned - 48)});
  };
  const step = 'inline-flex size-10 items-center justify-center rounded-md border border-zinc-300 hover:bg-zinc-100 disabled:cursor-default disabled:opacity-40 dark:border-zinc-700 dark:hover:bg-zinc-800';
  return (
    <div
      className={`table-frame relative ${card ? 'table-card overflow-hidden rounded-xl border border-zinc-300 bg-white dark:border-zinc-800 dark:bg-zinc-900' : ''} ${className}`}
    >
      {scroll && scroll !== 'none' && (
        <div role="group" aria-label={label} className="flex flex-wrap items-center justify-between gap-1 px-1 py-1">
          <TableScrollHint position={scroll} latestAtEnd={startAtEnd} allSizes={showScrollHint || !showMobileScrollHint}/>
          <div className="ml-auto flex gap-1">
            <button type="button" className={step} aria-label="向左捲動表格" disabled={scroll==='start'} onClick={() => move(-1)}>←</button>
            <button type="button" className={step} aria-label="向右捲動表格" disabled={scroll==='end'} onClick={() => move(1)}>→</button>
          </div>
        </div>
      )}
      <div className="relative">
      {/* Keyboard users can focus the region to scroll it sideways. */}
      <section
        ref={ref}
        aria-label={scroll && scroll!=='none'?label:undefined}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: Scrollable table region needs keyboard access.
        tabIndex={scroll && scroll!=='none'?0:undefined}
        data-scroll-x={scroll}
        // Keep absolutely positioned screen-reader text inside this scrollport.
        className={'table-scroller relative overflow-x-auto' + (dateColumns ? ' max-sm:@container max-sm:snap-x max-sm:snap-mandatory max-sm:scroll-pl-12' : '')}
      >
        {children}
      </section>
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-y-0 right-0 ${channelColumns ? 'w-2' : 'w-10'} bg-linear-to-l from-(--table-bg) transition-opacity ${dateColumns ? 'max-sm:hidden' : ''} ${scroll === 'start' || scroll === 'middle' ? 'opacity-100' : 'opacity-0'}`}
      />
      </div>
      {footer}
    </div>
  );
}
