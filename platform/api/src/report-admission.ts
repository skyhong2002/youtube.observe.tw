import {countReport} from './report-counters.js';
import type {ServerResponse} from 'node:http';
import {DataSourceUnavailable} from './db/client.js';
import {BoundedSlots} from './html-render-slots.js';

/** Hold a permit for a whole report (including its secondary reads), never
 * while sending the response. The SQL pool keeps its own hard limits. */
export function readQueue(active:number,waiting:number,waitMs:number,kind:'detailRejected'|'searchRejected'|'listingRejected'|'peopleRejected'|'aggregateRejected'='listingRejected'){
    const slots=new BoundedSlots(active,waiting,waitMs);
    return async function run<T>(load:()=>Promise<T>,response?:ServerResponse):Promise<T>{
        const controller=new AbortController();
        const cancel=()=>controller.abort();
        if(response?.destroyed)cancel();
        response?.once('close',cancel);
        const start=performance.now();
        const release=await slots.acquire(controller.signal);
        response?.off('close',cancel);
        try{
            // A delayed event loop can deliver a release before an overdue timer.
            if(!release||controller.signal.aborted||performance.now()-start>=waitMs){
                countReport(controller.signal.aborted?'disconnected':kind);
                throw new DataSourceUnavailable(undefined,'pool-admission');
            }
            return await load();
        }finally{release?.();}
    };
}

export function reportAdmission(){
    // During bursts each listing can launch its own identity, page, total,
    // and media queries. Leave live, readiness and home off this queue.
    const listings=readQueue(16,96,3250);
    // A channel insight spends most of its time waiting for the isolated
    // people worker. Do not hold a general listing permit while it does so.
    const insights=readQueue(16,72,6500,'peopleRejected');
    const evidence=readQueue(4,48,4500,'detailRejected');
    const detail=readQueue(6,48,2500,'detailRejected');
    return <T>(path:string,response:ServerResponse,load:()=>Promise<T>)=>
        path==='/channels/:id/insights'?insights(load,response):
        path==='/videos/:id/tags'?evidence(load,response):
        path==='/videos/:id'?detail(load,response):
        /^\/(?:channels|videos|tags)(?:\/|$)/.test(path)?listings(load,response):load();
}
