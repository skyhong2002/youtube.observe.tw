import type {ServerResponse} from 'node:http';
import {readQueue} from '../report-admission.js';
import {keywordVideoCache} from './keyword-video-cache.js';
import type {Query} from './query.js';
import type {ChannelIdentity} from './channel-identity.js';
import {countReport} from '../report-counters.js';

type Result={channel:ChannelIdentity|undefined;data:unknown};
const lists=new Set(['/videos','/videos/:id','/channels','/channels/:id','/channels/:id/videos',
    '/channels/:id/insights','/ai/channel-comparison','/people','/people/:name',
    '/tags','/tags/videos','/tags/:id/videos','/tags/:id/channels']);

// Cache the public report DTO only. The quota, authentication, media policy and
// response envelope still run per request. Do not cache cursors or partial totals.
export function publicReads(){
    const cache=keywordVideoCache<Result>({maxKeys:1024,maxPending:160,maxBytes:48*1024*1024,
        maxResultBytes:768*1024,ttlMs:60000,cacheable:({data})=>{
            const v=data as {totalStatus?:string;hasNext?:boolean};
            return !!v&&v.totalStatus!=='unavailable';
        }});
    const search=readQueue(2,12,1500,'searchRejected');
    return async(path:string,params:Record<string,string>,query:Query,response:ServerResponse,load:()=>Promise<Result>)=>{
        countReport('reportRequests');
        if(!lists.has(path))return load();
        const run=()=>query.q&&path.endsWith('/videos')?search(load,response):load();
        // Keyword lists have their own revision-aware cache in the report service.
        if(query.keyword!==undefined||query.cursor!==undefined||Object.values(query).some(v=>typeof v!=='string'))return run();
        const key=JSON.stringify([path,params,Object.entries(query).sort(([a],[b])=>a<b?-1:a>b?1:0)]);
        if(key.length>1800)return run();
        let executed=false;
        const result=await cache({keyword:key},undefined,()=>{executed=true;return run();});
        countReport(executed?'publicLoaded':'publicReused');
        return result;
    };
}
