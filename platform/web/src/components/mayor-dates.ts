import type {Search} from "@/lib/api";
import {queryString} from "@/lib/query-string";

// These are calendar offsets from the report's effective date, never predictions
// of which dates have observations. City windows include both endpoints.
export function mayorDay(date:string|undefined, delta:number) {
    if (!date || !/^\d{4}-\d\d-\d\d$/.test(date)) return;
    const time=Date.parse(date);
    if (!Number.isFinite(time) || new Date(time).toISOString().slice(0,10)!==date) return;
    const shifted=new Date(time+delta*86400000).toISOString();
    if (shifted[10]==="T") return shifted.slice(0,10);
}

export function cityWindow(city:string, search:Search, from:string, to:string) {
    return "/mayor/cities/"+encodeURIComponent(city)+queryString({
        ...search,city:undefined,days:undefined,today:undefined,offset:undefined,from,to,
    });
}
