import {openSync,readSync,closeSync,readFileSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {bins,grams,type SearchManifest,type SearchShard} from './search-grams.js';

export interface SearchInput {text:string;channels:number[];lower?:string;upper?:string;before?:string|null;maxPk?:string}
export type CandidateSet={broad?:boolean;dates?:Uint32Array;keys:Uint32Array;since:string;high:number};
function read(fd:number,start:number,size:number){
    const b=Buffer.allocUnsafeSlow(size);
    for(let i=0;i<size;){
        const n=readSync(fd,b,i,size-i,start+i);
        if(!n)throw Error('Truncated index');
        i+=n;
    }
    return b;
}
const header=(bins+1)*4;
function segment(dir:string,part:SearchShard){
    if(!/^[a-f0-9-]{36}\.idx$/.test(part.name)||part.rows<1||part.rows>65535)throw Error('Invalid segment');
    const path=join(dir,part.name);
    if(statSync(path).size!==part.bytes)throw Error('Index size');
    const fd=openSync(path,'r'),base=header+part.rows*12;
    try{
        const meta=new Uint32Array(read(fd,header,part.rows*12).buffer);
        return {meta,fd,base};
    }catch(e){closeSync(fd);throw e;}
}
const seconds=(s:string)=>Date.parse(s.replace(' ','T')+'Z')/1000;
export function archiveIndex(dir:string){
    const weights=readFileSync(join(dir,'weights'));
    if(weights.length!==131072)throw Error('Invalid weights');
    const map=new Uint16Array(weights.buffer,weights.byteOffset,65536);
    const handles=new Map<string,ReturnType<typeof segment>>();
    return {
        close(){for(const h of handles.values())closeSync(h.fd);handles.clear();},
        lookup(input:SearchInput):CandidateSet{
            const {parts,since,high,format}:SearchManifest=JSON.parse(readFileSync(join(dir,'manifest.json'),'utf8'));
            if(format!==1||!parts.length||!Number.isSafeInteger(high)||!Number.isFinite(seconds(since)))throw Error('Invalid index');
            const live=new Set(parts.map(p=>p.name));
            for(const [name,h] of handles)if(!live.has(name)){closeSync(h.fd);handles.delete(name);}
            const required=new Set<number>();
            grams(input.text,map,b=>required.add(b));
            if(!required.size)throw Error('Missing term');
            // Intersecting a subset is sufficient. SQL verifies the entire original string.
            const all=[...required],keys=all.length<=10?all:Array.from({length:10},(_,i)=>all[Math.floor(i*(all.length-1)/9)]);
            const channels=new Set(input.channels),min=input.lower?seconds(input.lower):0,
                max=Math.min(input.upper?seconds(input.upper):Infinity,input.before?seconds(input.before)+1:Infinity),
                ceiling=input.maxPk?Number(input.maxPk):Infinity;
            const matches=new Map<number,number>();
            for(const part of parts){
                let h=handles.get(part.name);
                if(!h){
                    h=segment(dir,part);
                    if(handles.size<360)handles.set(part.name,h);
                }
                const {fd,base,meta}=h;
                try{
                    const spans=keys.map(k=>{
                        const offsets=read(fd,k*4,8),start=offsets.readUInt32LE(),end=offsets.readUInt32LE(4);
                        if(start>end||end-start>part.rows||base+end*2>part.bytes)throw Error('Posting range');
                        return {start,n:end-start};
                    }).sort((a,b)=>a.n-b.n);
                    if(!spans[0].n)continue;
                    let ids:Uint16Array|undefined;
                    for(const {start,n} of spans){
                        if(ids&&(!ids.length||n>Math.max(16384,ids.length*500)))break;
                        const posting=new Uint16Array(read(fd,base+start*2,n*2).buffer);
                        if(!ids){ids=posting;continue;}
                        let out=0,j=0;
                        for(const i of ids){
                            while(j<n&&posting[j]<i)j++;
                            if(j<n&&posting[j]===i)ids[out++]=i;
                        }
                        ids=ids.subarray(0,out);
                    }
                    for(const i of ids!){
                        const p=i*3;
                        if(i>=part.rows)throw Error('Invalid posting');
                        if(meta[p]<=ceiling&&meta[p+1]>=min&&meta[p+1]<max&&(!channels.size||channels.has(meta[p+2]))){
                            matches.set(meta[p],meta[p+1]);
                            if(matches.size>300000)return {keys:new Uint32Array(),since,high,broad:true};
                        }
                    }
                }finally{if(!handles.has(part.name))closeSync(fd);}
            }
            const ordered=[...matches].sort((a,b)=>b[1]-a[1]||b[0]-a[0]);
            return {keys:Uint32Array.from(ordered,v=>v[0]),dates:Uint32Array.from(ordered,v=>v[1]),since,high};
        },
    };
}
