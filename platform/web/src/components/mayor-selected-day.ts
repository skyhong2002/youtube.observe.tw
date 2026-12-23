import {useSyncExternalStore} from 'react';

/** The date the /mayor trend chart is reading, for the candidate cards further down the page.
 * The report renders the two as separate client islands, so they share this value rather than a
 * provider. Only a mounted chart sets it, and clears it on leaving; the server never does. */
let current:string|undefined;
const listeners=new Set<()=>void>();
export const selectedDay={
 get:()=>current,
 set(next:string|undefined){if(next===current)return;current=next;for(const listener of listeners)listener();},
 subscribe(listener:()=>void){listeners.add(listener);return()=>{listeners.delete(listener);};},
};
export const useSelectedDay=()=>useSyncExternalStore(selectedDay.subscribe,selectedDay.get,()=>undefined);
