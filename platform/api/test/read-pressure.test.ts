import {it,expect} from 'vitest';
import {EventEmitter} from 'node:events';
import type {ServerResponse} from 'node:http';
import {publicReads} from '../src/reports/read-pressure.js';
it('coalesces identical public reads before admission, isolating filters, failures and cursors',async()=>{
    const load=publicReads(),res=new EventEmitter() as ServerResponse;
    let calls=0;
    const run=(q:string,cursor?:string)=>load('/videos',{},cursor?{q,cursor}:{q},res,async()=>{
        calls++;
        return {channel:undefined,data:{totalStatus:q==='partial'?'unavailable':'exact'}};
    });
    await Promise.all(Array.from({length:100},()=>run('古巴')));
    expect(calls).toBe(1);
    await run('古巴');await run('美國');
    expect(calls).toBe(2);
    for(let i=0;i<2;i++){await run('古巴','next');await run('partial');}
    expect(calls).toBe(6);
});
