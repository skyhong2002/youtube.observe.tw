import {Worker} from 'node:worker_threads';
import {existsSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {sql,type SQL} from 'drizzle-orm';
import type {Reader,Row} from './db/client.js';
import type {CandidateSet,SearchInput} from './search-index.js';
export type Lookup=(input:SearchInput)=>Promise<CandidateSet|undefined>;
export function searchReader(path:string){
    const dir=join(dirname(path),'search-v1');
    if(!existsSync(join(dir,'manifest.json')))return;
    const pending=new Map<number,(result?:CandidateSet)=>void>();
    let seq=0,ready=false;
    const worker=new Worker(new URL('./search-worker.mjs',import.meta.url),{workerData:dir,execArgv:[],resourceLimits:{maxOldGenerationSizeMb:256}});
    worker.on('message',message=>{
        if(message.ready){ready=true;console.log('SEARCH_READY');return;}
        pending.get(message.seq)?.(message.result);
    });
    worker.on('error',()=>console.error('SEARCH_WORKER_FAILED'));
    worker.on('exit',()=>{ready=false;for(const resolve of pending.values())resolve();});
    const lookup:Lookup=async input=>{
        if(!ready||pending.size>=4)return;
        return new Promise(resolve=>{
            const id=++seq;
            const timeout=setTimeout(()=>pending.get(id)?.(),3500);
            pending.set(id,value=>{clearTimeout(timeout);pending.delete(id);resolve(value);});
            worker.postMessage({seq:id,input});
        });
    };
    return {lookup,close:async()=>{await worker.terminate();}};
}

export async function metricSearchPrefix(reader:Reader,fields:SQL,filter:SQL,order:SQL,limit:number,offset:number){
    // An exact prefix of the metric index already contains the global
    // top page if enough rows survive. The PK suffix breaks metric ties.
    const rows=await reader.rows(sql`SELECT ${fields} FROM (
        SELECT pk FROM urt_video v ORDER BY ${order} LIMIT 8192
    ) ranked STRAIGHT_JOIN urt_video v ON v.pk=ranked.pk
    LEFT JOIN urt_count n ON n.u_id=v.u_id WHERE ${filter} ORDER BY ${order}
    LIMIT ${limit+1} OFFSET ${offset}`,{operation:'video-search-page'});
    if(rows.length>limit)return {rows:rows.slice(0,limit),hasNext:true};
}

// PK candidates are only a superset. The existing LIKE collation and scope
// decide every match. Re-include changed rows and all post-build insertions.
const keysTable=(keys:number[])=>sql`JSON_TABLE(${JSON.stringify(keys)},'$[*]' COLUMNS(pk BIGINT PATH '$'))`;
export async function indexedSearch(reader:Reader,match:CandidateSet,fields:SQL,filter:SQL,order:SQL,column:string,limit:number,offset:number){
    const {keys,dates,since,high}=match;
    const need=offset+limit+1,latest=column==='publishedAt';
    const metric=sql`v.${sql.identifier(column)}`;
    if(!latest&&keys.length>4000&&need<=1000){
        const page=await metricSearchPrefix(reader,fields,filter,order,limit,offset);
        if(page)return page;
    }
    const selected=new Map<number,string|null>();
    const hit=(r:Row)=>selected.set(Number(r.pk),r.sort_value==null?null:String(r.sort_value));
    const verify=async (candidates:SQL)=>{
        const rows=await reader.rows(sql`SELECT STRAIGHT_JOIN v.pk,${metric} AS sort_value
            FROM ${candidates} candidates STRAIGHT_JOIN urt_video v ON v.pk=candidates.pk
            LEFT JOIN urt_count n ON n.u_id=v.u_id WHERE ${filter} ORDER BY ${order} LIMIT ${need}`,
            {operation:'video-search-page'});
        for(const r of rows)hit(r);
    };
    // ctime is set on every metadata republication, including old videos.
    // Include the tail exactly once, even when the historical index has no hits.
    await verify(sql`(SELECT pk FROM urt_video WHERE ctime>=${since}
        UNION SELECT pk FROM urt_video WHERE pk>${high})`);
    for(let i=0;i<keys.length;){
        const end=Math.min(keys.length,i+(i===0&&latest?Math.min(4000,Math.max(256,need*2)):4000));
        await verify(keysTable(Array.from(keys.subarray(i,end))));
        i=end;
        if(latest&&dates&&i<keys.length&&selected.size>=need){
            // Only a complete verified prefix can terminate early. Any record
            // moved across the boundary is already covered by the ctime tail.
            const boundary=new Date(dates[i]*1000).toISOString().slice(0,19).replace('T',' ');
            let ahead=0;
            for(const [pk,t] of selected)if(t&&(t>boundary||t===boundary&&pk>keys[i]))ahead++;
            if(ahead>=need)break;
        }
    }
    if(!selected.size)return {rows:[],hasNext:false};
    // MariaDB applies the final ordering, including null metrics and all PK
    // ties. Hydrate only the selected page, never the full candidate payload.
    const rows=await reader.rows<Row>(sql`SELECT ${fields} FROM (
        SELECT STRAIGHT_JOIN v.pk FROM ${keysTable([...selected.keys()])} hits
        STRAIGHT_JOIN urt_video v ON v.pk=hits.pk LEFT JOIN urt_count n ON n.u_id=v.u_id
        WHERE ${filter} ORDER BY ${order} LIMIT ${limit+1} OFFSET ${offset}
    ) page_keys STRAIGHT_JOIN urt_video v ON v.pk=page_keys.pk
    LEFT JOIN urt_count n ON n.u_id=v.u_id ORDER BY ${order}`,{operation:'video-search-page'});
    return {rows:rows.slice(0,limit),hasNext:rows.length>limit};
}
