import {deferred} from './deferred.js';
import {EventEmitter} from 'node:events';
import type {ServerResponse} from 'node:http';
import {MySqlDialect} from 'drizzle-orm/mysql-core';
import {it,expect,vi} from 'vitest';
import {readQueue,reportAdmission} from '../src/report-admission.js';
import {buildApp} from '../src/app.js';
import type {Reader,Row} from '../src/db/client.js';

it('limits a 96-request burst before channel identity and lets live reads pass',async()=>{
    const dialect=new MySqlDialect(),gate=deferred<void>(),started=deferred<void>();
    let active=0,peak=0,identities=0;
    const reader:Reader={close:async()=>{},async rows<T extends Row>(q:Parameters<Reader['rows']>[0]){
        const {sql,params}=dialect.sqlToQuery(q);
        if(sql.includes('SELECT u_id,LEFT(title,256)')){
            identities++;active++;peak=Math.max(peak,active);
            if(active===16)started.resolve();
            await gate.promise;active--;
            return [{u_id:params[0],title:'test',flag_del:null}] as unknown as T[];
        }
        if(sql.includes('MIN(boundary'))return [{selected:0,nulls:0,cutoff:null}] as unknown as T[];
        if(sql.includes('COUNT(*) AS total'))return [{total:0}] as unknown as T[];
        return [];
    }};
    const app=buildApp({reader,publicApi:false});
    try{
        await app.ready();
        const all=Promise.all(Array.from({length:96},(_,i)=>app.inject('/api/v1/channels/'+(1+i)+'/videos')));
        try{
            await started.promise;
            expect((await app.inject('/api/v1/live/current')).statusCode).toBe(200);
            expect(identities).toBe(16);
        }finally{gate.resolve();}
        const results=await all;
        expect(results.map(r=>r.statusCode)).toEqual(Array(96).fill(200));
        expect(results.map(r=>r.json().meta.coverage.channelId)).toEqual(Array.from({length:96},(_,i)=>i+1));
        expect(peak).toBe(16);
    }finally{await app.close();}
});

it('drops disconnected, overflow and expired waiters without executing their SQL',async()=>{
    const run=readQueue(1,1,30),gate=deferred<void>();
    const first=run(()=>gate.promise);
    const response=new EventEmitter() as ServerResponse;
    const execute=vi.fn(async()=>1);
    const second=run(execute,response);
    await expect(run(execute)).rejects.toMatchObject({category:'pool-admission'});
    response.emit('close');
    await expect(second).rejects.toMatchObject({category:'pool-admission'});
    expect(response.listenerCount('close')).toBe(0);
    await expect(run(execute)).rejects.toMatchObject({category:'pool-admission'});
    gate.resolve();await first;
    expect(execute).not.toHaveBeenCalled();
    await expect(run(async()=>{throw new Error('failed');})).rejects.toThrow('failed');
    expect(await run(execute)).toBe(1);
});

it('keeps each app independent and does not charge unrelated endpoints against bulk permits',async()=>{
    const admit=reportAdmission(),other=reportAdmission(),gate=deferred<void>();
    const response=()=>new EventEmitter() as ServerResponse;
    const active=Array.from({length:16},()=>admit('/videos',response(),()=>gate.promise));
    try{
        expect(await other('/videos',response(),async()=>1)).toBe(1);
        expect(await admit('/home',response(),async()=>2)).toBe(2);
    }finally{gate.resolve();await Promise.all(active);}
});

it('batches fixed report counters and resets the next sample',async()=>{
    const {reportCounters}=await import('../src/report-counters.js');
    vi.useFakeTimers();
    try{
        const lines:string[]=[],count=reportCounters(line=>lines.push(line));
        count('peopleRejected');count('coverageDeferred');count('peopleRejected');
        expect(lines).toHaveLength(0);
        await vi.advanceTimersByTimeAsync(10000);
        count('coverageAvailable');
        await vi.advanceTimersByTimeAsync(10000);
        expect(lines.map(line=>JSON.parse(line).counts)).toEqual([{peopleRejected:2,coverageDeferred:1},{coverageAvailable:1}]);
    }finally{vi.useRealTimers();}
});

it('keeps channel insight waiters out of the main listing queue',async()=>{
    const admit=reportAdmission(),gate=deferred<void>();
    const response=()=>new EventEmitter() as ServerResponse;
    const active=Array.from({length:16},()=>admit('/channels/:id/insights',response(),()=>gate.promise));
    try{expect(await admit('/videos',response(),async()=>1)).toBe(1);}
    finally{gate.resolve();await Promise.all(active);}
});

it('allows a short stall on the reserved evidence reader without starting extra work',async()=>{
 vi.useFakeTimers();
 const admit=reportAdmission(),gate=deferred<void>(),run=vi.fn(async()=>1);
 const response=()=>new EventEmitter() as ServerResponse;
 const jobs=Array.from({length:4},()=>admit('/videos/:id/tags',response(),()=>gate.promise));
 try{
   const waiting=admit('/videos/:id/tags',response(),run);
   await vi.advanceTimersByTimeAsync(3500);
   expect(run).not.toHaveBeenCalled();
   gate.resolve();
   expect(await waiting).toBe(1);
 }finally{gate.resolve();await Promise.all(jobs);vi.useRealTimers();}
});
