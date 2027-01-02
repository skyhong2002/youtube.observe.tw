import {Worker} from 'node:worker_threads';
import {securePublicHtml} from './public-html-csp.js';

type Result=ReturnType<typeof securePublicHtml>;
type Task={resolve:(value:Result)=>void;reject:(error:Error)=>void;timer:NodeJS.Timeout};

// Parse untrusted documents off the gateway event loop. The caller holds a
// bounded rendering permit for the whole job, including validation and encoding.
export function htmlChecks(options:Parameters<typeof securePublicHtml>[1]){
  let next=0,closed=false;
  const pool=Array.from({length:2},()=>{
    const pending=new Map<number,Task>();
    let active:Worker|undefined,ready=false;
    function start(){
      if(closed)return;
      const worker=new Worker(new URL('./html-check-worker.mjs',import.meta.url),{
        execArgv:[],resourceLimits:{maxOldGenerationSizeMb:224},
        workerData:{assets:options.assets,themeScript:options.themeScript,analytics:options.analytics}
      });
      active=worker;
      worker.on('message',({id,result,ready:started})=>{
        if(worker!==active)return;
        if(started){ready=true;console.log('HTML_CHECK_READY');return;}
        const job=pending.get(id);
        if(!job)return;
        pending.delete(id);clearTimeout(job.timer);
        if(!result){job.reject(Error('HTML rejected'));return;}
        job.resolve({...result,body:Buffer.from(result.body.buffer,result.body.byteOffset,result.body.byteLength)});
      });
      worker.on('error',()=>console.error('HTML_CHECK_WORKER_FAILED'));
      worker.once('exit',()=>{
        if(worker!==active)return;
        ready=false;active=undefined;
        for(const job of pending.values()){clearTimeout(job.timer);job.reject(Error('HTML check interrupted'));}
        pending.clear();
        if(!closed)setTimeout(start,5000).unref();
      });
    }
    start();
    return {
      get count(){return ready?pending.size:Infinity;},
      check(html:Buffer):Promise<Result>{
        if(closed)throw Error('HTML checks closed');
        if(!active||!ready)return Promise.resolve(securePublicHtml(html,options));
        const worker=active,id=++next;
        return new Promise((resolve,reject)=>{
          const timer=setTimeout(()=>{void worker.terminate();},10000).unref();
          pending.set(id,{resolve,reject,timer});
          const data=Uint8Array.from(html);
          worker.postMessage({id,html:data},[data.buffer]);
        });
      },
      close:async()=>{if(active)await active.terminate();}
    };
  });
  return {
    get ready(){return pool.every(w=>Number.isFinite(w.count));},
    check:(html:Buffer)=>pool.reduce((a,b)=>a.count<=b.count?a:b).check(html),
    async close(){closed=true;await Promise.all(pool.map(w=>w.close()));}
  };
}
