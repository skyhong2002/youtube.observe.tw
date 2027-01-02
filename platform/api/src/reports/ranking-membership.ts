import {DataSourceUnavailable} from '../db/client.js';
import {countReport} from '../report-counters.js';
import type {TrendStore} from '../trend-store.js';
import type {RankedPoolClient} from './tag-ranked-pool.js';

// For old external links that predate local history, keep only the validated
// names until the upstream expiry. The full pool client also coalesces fetches.
export function rankingMembership(store:TrendStore|undefined,client:RankedPoolClient|undefined,clock:()=>Date){
    const remote=new Map<string,{expires:number;tags:Set<string>;bytes:number}>();
    let bytes=0;
    return async(window:{since:string;until:string})=>{
        const archived=store?.publishedTags?.(window);
        if(archived){countReport('rankingArchiveHit');return new Set(archived);}
        const key=JSON.stringify([window.since,window.until]),hit=remote.get(key);
        if(hit&&hit.expires>clock().getTime())return hit.tags;
        if(!client)throw new DataSourceUnavailable();
        countReport('rankingRemote');
        try{
            const pool=await client.load(window);
            const tags=new Set(pool.entries.map(e=>e.tag)),expires=Date.parse(pool.provenance.expiresAt);
            let cost=256;
            for(const tag of tags)cost+=tag.length*2+96;
            const cap=16*1024*1024;
            if(expires>clock().getTime()&&cost<=cap){
                for(const [id,entry] of remote){
                    if(id===key||entry.expires<=clock().getTime()||remote.size>=128||bytes+cost>cap){
                        remote.delete(id);
                        bytes-=entry.bytes;
                    }
                }
                remote.set(key,{expires,tags,bytes:cost});
                bytes+=cost;
            }
            return tags;
        }catch{
            countReport('rankingRemoteFailed');
            throw new DataSourceUnavailable();
        }
    };
}
