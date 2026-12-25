'use client';

import {composingFilterKey} from '@/lib/filter-picker';
import {useEffect,useRef,type ReactNode} from 'react';

const GAP=8;
/** How far to scroll so an opened menu ends inside the viewport, without pushing its button under the site header. */
export const menuShift=(buttonTop:number,menuBottom:number,viewportBottom:number,headerBottom:number)=>
    Math.max(0,Math.min(menuBottom+GAP-viewportBottom,buttonTop-headerBottom-GAP));

/** Keeps a picker opened inside the returned box, whose menu floats and grows, within the viewport. */
function useRevealedMenu(){
    const panel=useRef<HTMLDivElement>(null);
    useEffect(()=>{
        const box=panel.current;
        if(!box)return;
        // A picker inside the panel still floats over the report, and grows once its options arrive.
        const reveal=()=>{
            const button=box.querySelector('button[aria-expanded="true"][aria-controls]');
            const menu=button && document.getElementById(button.getAttribute('aria-controls')!);
            if(!button || !menu)return;
            const header=document.querySelector('[data-site-header]')?.getBoundingClientRect().bottom ?? 0;
            const top=menuShift(button.getBoundingClientRect().top,menu.getBoundingClientRect().bottom,document.documentElement.clientHeight,header);
            if(top)window.scrollBy({top});
        };
        const observer=new MutationObserver(reveal);
        observer.observe(box,{childList:true,subtree:true});
        return ()=>observer.disconnect();
    },[]);
    return panel;
}

/** The same live filters where the screen is wide enough to leave them open. */
export function LiveFilterPanel({children,className}:{children:ReactNode;className:string}) {
    return <div ref={useRevealedMenu()} className={className}>{children}</div>;
}

/** A native disclosure that opens in the page flow: the report moves down, so neither the table header
 * that follows the page nor the site header can cover the panel, with or without scripts.
 * Below `lg` two of them share a row; `side` says which half this one is, and its panel spans both. */
export function LiveDisclosure({summary,children,side,className=''}:{summary:ReactNode;children:ReactNode;side:'start'|'end';className?:string}) {
    const panel=useRevealedMenu();
    // Nothing closes on an outside press: the report would move up under the pointer before the click lands.
    return <details name="live-controls" className={'group/panel min-w-0 text-sm '+className}
        onToggle={event=>{
            // Browsers without exclusive `name` groups would otherwise stack both panels in one place.
            const opened=event.currentTarget;
            if(opened.open)document.querySelectorAll<HTMLDetailsElement>('details[name="live-controls"][open]').forEach(item=>{if(item!==opened)item.open=false;});
        }}
        onKeyDown={event=>{
            if(event.key==='Escape' && !composingFilterKey(event.nativeEvent) && event.currentTarget.open){
                // Closing a panel must not also clear the browser's search input.
                event.preventDefault();
                event.currentTarget.open=false;
                event.currentTarget.querySelector('summary')?.focus();
            }
        }}>
        <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 rounded-xl border border-zinc-300 bg-white px-3 py-1 text-left group-open/panel:border-brand-700 dark:border-zinc-700 dark:bg-zinc-950 dark:group-open/panel:border-brand-500 [&::-webkit-details-marker]:hidden">
            {summary}
            <span aria-hidden="true" className="ml-auto shrink-0 group-open/panel:rotate-180">▾</span>
        </summary>
        <div ref={panel} className={'mt-1 w-[calc(200%+0.5rem)] rounded-xl border border-zinc-300 bg-white p-3 lg:w-full dark:border-zinc-700 dark:bg-zinc-950'+(side==='end'?' ml-[calc(-100%-0.5rem)] lg:ml-0':'')}>{children}</div>
    </details>;
}
