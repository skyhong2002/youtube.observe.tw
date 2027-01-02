import {Worker} from 'node:worker_threads';
import type {VideoData} from './contracts.js';
import {DataQueryFailed,DataSourceUnavailable} from './db/client.js';
import {NotFound} from './reports/query.js';

type Job={resolve:(data:VideoData)=>void;reject:(err:Error)=>void;timer:NodeJS.Timeout};
type Message={ready:true}|{seq:number;data?:VideoData;status?:number};

// One reserved read connection and its own event loop. The HTTP process still
// owns access policy, request deduplication, envelopes and bounded admission.
export function videoDetailReader(fallback:(id:string)=>Promise<VideoData>){
    let active:Worker|undefined,ready=false,closed=false,seq=0,retryAfter=0;
    const pending=new Map<number,Job>();
    function stop(worker:Worker){
        if(worker!==active)return;
        ready=false;active=undefined;retryAfter=Date.now()+30000;
        for(const job of pending.values()){
            clearTimeout(job.timer);
            job.reject(new DataSourceUnavailable());
        }
        pending.clear();
    }
    function start(){
        if(active||closed||Date.now()<retryAfter)return;
        const worker=new Worker(new URL('./video-detail-worker.mjs',import.meta.url),{
            execArgv:[],resourceLimits:{maxOldGenerationSizeMb:256},
        });
        active=worker;
        worker.on('message',(m:Message)=>{
            if(active!==worker)return;
            if('ready' in m){ready=true;console.log('VIDEO_DETAIL_READY');return;}
            const job=pending.get(m.seq);
            if(!job)return;
            clearTimeout(job.timer);pending.delete(m.seq);
            if(m.data)job.resolve(m.data);
            else job.reject(m.status===404?new NotFound():m.status===500?
                new DataQueryFailed('VIDEO_DETAIL_FAILED'):new DataSourceUnavailable());
        });
        worker.on('error',()=>{console.error('VIDEO_DETAIL_WORKER_FAILED');stop(worker);});
        worker.once('exit',()=>stop(worker));
    }
    start();
    return {
        get ready(){return ready;},
        async load(id:string):Promise<VideoData>{
            if(closed)throw new DataSourceUnavailable();
            start();
            const worker=active;
            if(!worker||!ready)return fallback(id);
            if(pending.size>=6)throw new DataSourceUnavailable(undefined,'pool-admission');
            return new Promise((resolve,reject)=>{
                const key=++seq;
                const timer=setTimeout(()=>{
                    // No unbounded backlog if the driver or worker stops responding.
                    stop(worker);
                    void worker.terminate();
                },10000).unref();
                pending.set(key,{resolve,reject,timer});
                worker.postMessage({id,seq:key});
            });
        },
        async close(){
            closed=true;
            if(active){const worker=active;stop(worker);await worker.terminate();}
        },
    };
}
