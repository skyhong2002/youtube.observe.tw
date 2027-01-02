import {countReport} from './report-counters.js';
import {Worker} from 'node:worker_threads';
import type {VideoData} from './contracts.js';
import {DataQueryFailed,DataSourceUnavailable} from './db/client.js';
import type {PeopleRequest,loadPeople} from './reports/people-request.js';
import type {DataSourceFailureCategory} from './db/client.js';
import {BadQuery,NotFound} from './reports/query.js';

type Job<T>={resolve:(data:T)=>void;reject:(err:Error)=>void;timer:NodeJS.Timeout};
type Message<T>={ready:true}|{seq:number;data?:T;status?:number;message?:string;category?:DataSourceFailureCategory};

// One reserved read connection and its own event loop. The HTTP process still
// owns access policy, request deduplication, envelopes and bounded admission.
export function videoDetailReader(fallback:(id:string)=>Promise<VideoData>){
    return reportReader('VIDEO_DETAIL',fallback,6,256);
}

export function peopleReader(fallback:(input:PeopleRequest)=>ReturnType<typeof loadPeople>){
    return reportReader<PeopleRequest,Awaited<ReturnType<typeof loadPeople>>>('PEOPLE',fallback,112,512);
}

function reportReader<I,T>(kind:'VIDEO_DETAIL'|'PEOPLE',fallback:(input:I)=>Promise<T>,limit:number,heap:number){
    let active:Worker|undefined,ready=false,closed=false,seq=0,retryAfter=0;
    const pending=new Map<number,Job<T>>();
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
            workerData:kind,execArgv:[],resourceLimits:{maxOldGenerationSizeMb:heap},
        });
        active=worker;
        worker.on('message',(m:Message<T>)=>{
            if(active!==worker)return;
            if('ready' in m){ready=true;console.log(kind+'_READY');return;}
            const job=pending.get(m.seq);
            if(!job)return;
            clearTimeout(job.timer);pending.delete(m.seq);
            if(m.data)job.resolve(m.data);
            else if(m.status===400)job.reject(new BadQuery(m.message));
            else if(m.status===422)job.reject(Object.assign(new Error('Report exceeds capacity'),{statusCode:422}));
            else job.reject(m.status===404?new NotFound():m.status===500?
                new DataQueryFailed(kind+'_FAILED'):new DataSourceUnavailable(undefined,m.category));
        });
        worker.on('error',()=>{console.error(kind+'_WORKER_FAILED');stop(worker);});
        worker.once('exit',()=>stop(worker));
    }
    start();
    return {
        get ready(){return ready;},
        async load(input:I):Promise<T>{
            if(closed)throw new DataSourceUnavailable();
            start();
            const worker=active;
            if(!worker||!ready)return fallback(input);
            if(pending.size>=limit){
                countReport(kind==='PEOPLE'?'peopleWorkerRejected':'detailRejected');
                throw new DataSourceUnavailable(undefined,'pool-admission');
            }
            return new Promise((resolve,reject)=>{
                const key=++seq;
                const timer=setTimeout(()=>{
                    // No unbounded backlog if the driver or worker stops responding.
                    stop(worker);
                    void worker.terminate();
                },kind==='PEOPLE'?15000:10000).unref();
                pending.set(key,{resolve,reject,timer});
                worker.postMessage({input,seq:key});
            });
        },
        async close(){
            closed=true;
            if(active){const worker=active;stop(worker);await worker.terminate();}
        },
    };
}
