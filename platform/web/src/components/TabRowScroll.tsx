'use client';
import { useEffect, useRef } from 'react';

/** Keeps the selected tab and keyboard focus in view without scrolling the page. */
export default function TabRowScroll() {
    const marker = useRef<HTMLSpanElement>(null);
    useEffect(() => {
        const row = marker.current?.parentElement;
        if (!row) return;
        const current = row.querySelector<HTMLElement>('[aria-current="page"]');
        if (current && row.scrollWidth > row.clientWidth) {
            const right = current.offsetLeft - row.offsetLeft + current.offsetWidth;
            if (right > row.clientWidth - 24) {
                // Start the row at a whole tab, so its left edge never shows half a word.
                const wanted = right - row.clientWidth + 48;
                const starts = [...row.children].filter((el) => el !== marker.current).map((el) => (el as HTMLElement).offsetLeft - row.offsetLeft);
                const start = starts.find((x) => x >= wanted) ?? wanted;
                row.scrollLeft = Math.max(0, start);
            }
        }
        const update = () => {
            const more = row.scrollWidth - row.clientWidth;
            const start = row.scrollLeft > 2, end = row.scrollLeft < more - 2;
            row.dataset.fade = more <= 2 ? '' : start && end ? 'both' : end ? 'end' : start ? 'start' : '';
        };
        let focusFrame = 0;
        const revealFocus = () => {
            cancelAnimationFrame(focusFrame);
            // Let the browser finish its own focus scroll before checking the visible area.
            focusFrame = requestAnimationFrame(() => {
                const target = row.ownerDocument.activeElement;
                if (!(target instanceof HTMLElement) || target === row || !row.contains(target) ||
                    !target.matches(':focus-visible') || row.scrollWidth <= row.clientWidth) return;
                const rowLeft = row.getBoundingClientRect().left + row.clientLeft;
                const {left, right} = target.getBoundingClientRect();
                // Leave room for the 20px/40px fades and the 4px focus outline.
                const startGap = left - rowLeft - 24;
                const endGap = right - rowLeft - row.clientWidth + 44;
                if (startGap < 0) row.scrollLeft += startGap;
                else if (endGap > 0) row.scrollLeft += endGap;
                update();
            });
        };
        update();
        row.addEventListener('scroll', update, { passive: true });
        row.addEventListener('focusin', revealFocus);
        const observer = new ResizeObserver(update);
        observer.observe(row);
        return () => {
            row.removeEventListener('scroll', update);
            row.removeEventListener('focusin', revealFocus);
            cancelAnimationFrame(focusFrame);
            observer.disconnect();
        };
    }, []);
    return <span ref={marker} hidden />;
}
