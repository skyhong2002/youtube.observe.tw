'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';

/** Keeps the selected tab and keyboard focus in view without scrolling the page. */
export default function TabRowScroll() {
    const marker = useRef<HTMLSpanElement>(null);
    useEffect(() => {
        const row = marker.current?.parentElement;
        if (!row) return;
        // Re-check on a viewport change (including device rotation), without
        // resetting a user's manual scroll while the row width is unchanged.
        let lastWidth = -1;
        const revealCurrent = () => {
            if (lastWidth === row.clientWidth) return;
            lastWidth = row.clientWidth;
            const current = row.querySelector<HTMLElement>('[aria-current="page"]');
            if (!current || row.scrollWidth <= row.clientWidth) return;
            const start = current.getBoundingClientRect().left - row.getBoundingClientRect().left + row.scrollLeft;
            const end = start + current.offsetWidth;
            if (end > row.scrollLeft + row.clientWidth - 44 || start < row.scrollLeft + 24)
                row.scrollLeft = Math.max(0, start - (row.clientWidth - current.offsetWidth) / 2);
        };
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
        revealCurrent();
        update();
        row.addEventListener('scroll', update, { passive: true });
        row.addEventListener('focusin', revealFocus);
        const observer = new ResizeObserver(() => { revealCurrent(); update(); });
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


/** Short rows remain links. A long row gets one labelled selector on narrow
 * screens. Before hydration the same links wrap and work without scripts. */
export function ExpandableTabs({children,label,className,current,compact}:{
    children:ReactNode;label:string;className:string;current?:string;compact:boolean;
}) {
    const [enhanced,setEnhanced]=useState(false);
    const [expanded,setExpanded]=useState(false);
    const button=useRef<HTMLButtonElement>(null);
    useEffect(()=>setEnhanced(true),[]);
    const collapsible=compact&&enhanced;
    return <nav aria-label={label} onKeyDown={e=>{
        if(e.key==='Escape'&&expanded){setExpanded(false);button.current?.focus();}
    }} className={`sm:mr-2 inline-flex max-w-full flex-col gap-1 rounded-lg bg-zinc-100 p-1 align-top text-sm dark:bg-zinc-900 ${collapsible?'max-sm:w-full':''} ${className}`}>
        {collapsible&&<button ref={button} type="button" aria-expanded={expanded} onClick={()=>setExpanded(open=>!open)}
            className="flex min-h-10 w-full items-center gap-2 rounded-md bg-white px-2 text-left shadow-sm sm:hidden dark:bg-zinc-800">
            <span className="text-zinc-600 dark:text-zinc-300">{label}</span>
            <span className="ml-auto font-semibold text-brand-800 [overflow-wrap:anywhere] dark:text-brand-200">{current||'查看選項'}</span>
            <span aria-hidden="true">{expanded?'▴':'▾'}</span>
        </button>}
        <div className={`flex min-w-0 flex-wrap gap-1 ${collapsible&&!expanded?'max-sm:hidden':''}`}>{children}</div>
    </nav>;
}
