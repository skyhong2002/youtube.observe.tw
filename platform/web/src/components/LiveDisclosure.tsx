'use client';

import {composingFilterKey} from '@/lib/filter-picker';
import {useEffect,useRef,type ReactNode} from 'react';

/** A native disclosure whose panel covers the report instead of pushing it down. It positions
 * against the nearest `relative` ancestor, so neighbours in one row share the full-width panel.
 * Without scripts the summaries still toggle, and the shared name keeps only one of them open. */
export function LiveDisclosure({summary,children,className=''}:{summary:ReactNode;children:ReactNode;className?:string}) {
    const box=useRef<HTMLDetailsElement>(null);
    useEffect(()=>{
        const outside=(event:PointerEvent)=>{
            if(box.current?.open && !box.current.contains(event.target as Node))box.current.open=false;
        };
        document.addEventListener('pointerdown',outside);
        return ()=>document.removeEventListener('pointerdown',outside);
    },[]);
    return <details ref={box} name="live-controls" className={'group/panel min-w-0 text-sm '+className}
        onBlur={event=>{
            // Tabbing past the panel must not leave the focused row covered. Clicking blank space in
            // the panel focuses <main>, an ancestor: that is still inside, so keep it open.
            const next=event.relatedTarget;
            if(next && !event.currentTarget.contains(next) && !next.contains(event.currentTarget))event.currentTarget.open=false;
        }}
        onKeyDown={event=>{
            if(event.key==='Escape' && !composingFilterKey(event.nativeEvent) && event.currentTarget.open){
                // Closing a panel must not also clear the browser's search input.
                event.preventDefault();
                event.currentTarget.open=false;
                event.currentTarget.querySelector('summary')?.focus();
            }
        }}>
        <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 rounded-xl border border-zinc-300 bg-white px-3 py-1 text-left group-open/panel:border-brand-700 dark:border-zinc-700 dark:bg-zinc-950 [&::-webkit-details-marker]:hidden">
            {summary}
            <span aria-hidden="true" className="ml-auto shrink-0 group-open/panel:rotate-180">▾</span>
        </summary>
        <div className="absolute inset-x-0 top-full z-20 mt-1 rounded-xl border border-zinc-300 bg-white p-3 shadow-xl dark:border-zinc-700 dark:bg-zinc-950">{children}</div>
    </details>;
}
