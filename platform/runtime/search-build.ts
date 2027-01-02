import {rmSync,mkdirSync,writeFileSync,renameSync,statfsSync,readFileSync,existsSync,openSync,writeSync,closeSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {randomUUID} from 'node:crypto';
import mysql,{type Connection,type RowDataPacket} from 'mysql2/promise';
import {bins,grams,type SearchManifest,type SearchShard} from '../api/src/search-grams.js';

type Video={pk:number;title:string|null;description:string|null;publishedAt:string;u_id:number};
const bytes=(a:Uint32Array|Uint16Array)=>Buffer.from(a.buffer,a.byteOffset,a.byteLength);
export async function characterWeights(c:Connection){
    const weights=new Uint16Array(65536);
    const dict=new Map<string,number>();
    for(let i=0;i<65536;i+=4096){
        const ids=Array.from({length:4096},(_,k)=>i+k).filter(n=>n<0xd800||n>0xdfff);
        const [rows]=await c.execute<RowDataPacket[]>(`SELECT n,HEX(WEIGHT_STRING(CONVERT(CONVERT(UNHEX(LPAD(HEX(n),4,'0')) USING utf16)
            USING utf8mb4) COLLATE utf8mb4_unicode_ci)) AS w FROM JSON_TABLE(?, '$[*]' COLUMNS(n INT PATH '$')) j`,[JSON.stringify(ids)]);
        if(rows.length!==ids.length)throw Error('Weight count');
        for(const {n,w} of rows){
            if(typeof w!=='string')throw Error('Weight unavailable');
            if(!dict.has(w))dict.set(w,dict.size+1);
            weights[n]=dict.get(w)!;
        }
    }
    if(weights[65]!==weights[97]||!weights[0x53e4])throw Error('Weight check');
    return weights;
}
export function writeSegment(dir:string,rows:Video[],weights:Uint16Array):SearchShard{
    if(!rows.length||rows.length>65535)throw Error('Segment size');
    const seen=new Uint16Array(bins),offsets=new Uint32Array(bins+1),meta=new Uint32Array(rows.length*3);
    let total=0;
    const lists:Uint32Array[]=[];
    const scratch=new Uint32Array(bins);
    let id=0,len=0;
    const add=(bin:number)=>{
        if(seen[bin]===id)return;
        seen[bin]=id;scratch[len++]=bin;offsets[bin+1]++;
    };
    for(const row of rows){
        const i=id++*3;
        const published=Date.parse(row.publishedAt.replace(' ','T')+'Z')/1000;
        if(!Number.isSafeInteger(row.pk)||row.pk<1||row.pk>0xffffffff||!Number.isSafeInteger(published)||
            published<0||published>0xffffffff||!Number.isSafeInteger(row.u_id)||row.u_id<0||row.u_id>0xffffffff)throw Error('Invalid source metadata');
        meta[i]=row.pk;meta[i+1]=published;meta[i+2]=row.u_id;
        len=0;
        grams(row.title??'',weights,add);grams(row.description??'',weights,add);
        total+=len;
        if(total>85000000)throw Error('Segment memory limit');
        lists.push(scratch.slice(0,len));
    }
    for(let i=1;i<=bins;i++)offsets[i]+=offsets[i-1];
    const positions=offsets.slice(),postings=new Uint16Array(total);
    for(let i=0;i<lists.length;i++){
        const list=lists[i];
        for(let j=0;j<list.length;j++)postings[positions[list[j]]++]=i;
    }
    const name=randomUUID()+'.idx',file=join(dir,name);
    const fd=openSync(file,'wx',0o600);
    try{
        for(const b of [bytes(offsets),bytes(meta),bytes(postings)]){
            let i=0;
            while(i<b.length)i+=writeSync(fd,b,i,b.length-i);
        }
    }finally{closeSync(fd);}
    const size=offsets.byteLength+meta.byteLength+postings.byteLength;
    if(statSync(file).size!==size)throw Error('Short segment');
    return {name,rows:rows.length,last:rows.at(-1)!.pk,bytes:size};
}
function atomic(file:string,data:Buffer|string){
    const tmp=file+'.'+randomUUID();
    writeFileSync(tmp,data,{mode:0o600,flag:'wx'});renameSync(tmp,file);
}
export async function build(c:Connection,dir:string,execute=false,reserve=12*1024**3){
    const [locked]=await c.query<RowDataPacket[]>("SELECT GET_LOCK('youtube-ts-search-index-v1',0) ok");
    if(locked[0].ok!==1)throw Error('Writer busy');
    const [source]=await c.query<RowDataPacket[]>("SELECT MAX(pk) high,DATE_FORMAT(UTC_TIMESTAMP()+INTERVAL 7 HOUR,'%Y-%m-%d %H:%i:%s') since FROM urt_video");
    const high=Number(source[0].high),since=source[0].since;
    if(!Number.isSafeInteger(high)||high<1)throw Error('Missing archive');
    console.log('SEARCH_SOURCE',high,since,execute?'build':'preview');
    if(!execute)return;
    mkdirSync(dir,{recursive:true,mode:0o700});
    const progress=join(dir,'progress.json'),manifest=join(dir,'manifest.json');
    if(existsSync(manifest))throw Error('Already published');
    const state:SearchManifest=existsSync(progress)?JSON.parse(readFileSync(progress,'utf8')):{format:1,high,since,parts:[]};
    const weights=await characterWeights(c);
    if(state.parts.length&&!readFileSync(join(dir,'weights')).equals(bytes(weights)))throw Error('Collation changed');
    atomic(join(dir,'weights'),bytes(weights));
    let last=state.parts.at(-1)?.last??0;
    while(last<state.high){
        const fs=statfsSync(dir);
        if(fs.bavail*fs.bsize<reserve)throw Error('Search disk reserve');
        const rows:Video[]=[];
        while(rows.length<65535){
            const limit=Math.min(4096,65535-rows.length);
            const [batch]=await c.query<RowDataPacket[]>(`SELECT pk,title,description,publishedAt,u_id FROM urt_video
                WHERE pk>? AND pk<=? ORDER BY pk LIMIT ?`,[last,state.high,limit]);
            if(!batch.length)break;
            rows.push(...batch as Video[]);
            last=batch.at(-1)!.pk;
            await delay(8);
        }
        if(!rows.length)break;
        const part=writeSegment(dir,rows,weights);
        state.parts.push(part);atomic(progress,JSON.stringify(state));
        console.log('SEARCH_SEGMENT',state.parts.length,part.last,part.rows,part.bytes);
    }
    if(!state.parts.length)throw Error('Empty search');
    for(const part of state.parts)if(statSync(join(dir,part.name)).size!==part.bytes)throw Error('Missing segment');
    atomic(manifest,JSON.stringify(state));
    console.log('SEARCH_READY',state.parts.reduce((n,p)=>n+p.rows,0),state.parts.reduce((n,p)=>n+p.bytes,0));
}
if(process.argv[1]?.endsWith('/search-build.ts')){
    const c=await mysql.createConnection({uri:readFileSync(process.env.TS_TREND_REPORTS_FILE!,'utf8').trim(),dateStrings:true});
    try{
        await c.query('SET SESSION max_statement_time=5');
        await build(c,process.env.SEARCH_DIR!,process.argv.includes('--execute'));
    }catch(e){console.error('SEARCH_BUILD_FAILED',(e as {code?:string}).code??(e as Error).message.slice(0,50));process.exitCode=1;}
    finally{c.destroy();}
}

// The TS ingestion writers set Taipei ctime on every metadata republication.
// Leave overlap for in-flight discovery and include inserts independently by PK.
export async function appendChanges(c:Connection,dir:string,reserve=12*1024**3){
    const [lock]=await c.query<RowDataPacket[]>("SELECT GET_LOCK('youtube-ts-search-index-v1',0) ok");
    if(lock[0].ok!==1)return;
    const file=join(dir,'manifest.json');
    const state:SearchManifest=JSON.parse(readFileSync(file,'utf8'));
    const [now]=await c.query<RowDataPacket[]>("SELECT MAX(pk) high,DATE_FORMAT(UTC_TIMESTAMP()+INTERVAL 465 MINUTE,'%Y-%m-%d %H:%i:%s') since FROM urt_video");
    const {since,high}=now[0];
    if(state.format!==1||since<=state.since||!Number.isSafeInteger(high)||high<state.high)return;
    // Rebuild only the open tail until a segment is full. Avoid accumulating
    // thousands of nearly empty posting tables on a quiet site.
    const previous=state.open;
    const start=previous?.since??state.since,after=previous?.high??state.high;
    const weights=readFileSync(join(dir,'weights'));
    if(weights.length!==131072)throw Error('Invalid weights');
    const map=new Uint16Array(weights.buffer,weights.byteOffset,65536);
    const [keys]=await c.query<RowDataPacket[]>(`SELECT pk FROM urt_video WHERE ctime>=? AND ctime<?
        UNION SELECT pk FROM urt_video WHERE pk>? AND pk<=? ORDER BY pk LIMIT 200001`,[start,since,after,high]);
    if(keys.length>200000)throw Error('Update exceeds search budget');
    const retired=previous&&state.parts.at(-1)?.name===previous.name?state.parts.pop():undefined;
    if(previous&&!retired)throw Error('Invalid open segment');
    delete state.open;
    const before=state.parts.length;
    for(let i=0;i<keys.length;i+=65535){
        const fs=statfsSync(dir);
        if(fs.bavail*fs.bsize<reserve)throw Error('Search disk reserve');
        const group=keys.slice(i,i+65535),rows:Video[]=[];
        for(let j=0;j<group.length;j+=2000){
            const [batch]=await c.query<RowDataPacket[]>('SELECT pk,title,description,publishedAt,u_id FROM urt_video WHERE pk IN (?) ORDER BY pk',[group.slice(j,j+2000).map(r=>r.pk)]);
            rows.push(...batch as Video[]);
            await delay(40);
        }
        if(rows.length)state.parts.push(writeSegment(dir,rows,map));
    }
    if(keys.length&&keys.length<24000&&state.parts.length===before+1){
        state.open={name:state.parts.at(-1)!.name,high:after,since:start};
    }
    atomic(file,JSON.stringify({...state,high,since}));
    // Only unpublished, disposable builder output from the rotating tail.
    // Base shards and every file referenced by the manifest are immutable.
    if(retired&&/^[a-f0-9-]{36}\.idx$/.test(retired.name)&&!state.parts.some(p=>p.name===retired.name)){
        rmSync(join(dir,retired.name),{force:true});
    }
    console.log('SEARCH_UPDATED',keys.length,since);
}
