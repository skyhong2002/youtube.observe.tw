import {it,expect} from 'vitest';
import {keywordVideoCache,keywordVideoCacheKey} from '../src/reports/keyword-video-cache.js';
import {DataSourceUnavailable} from '../src/db/client.js';
import {reports} from '../src/reports/service.js';
import type {Reader,Row} from '../src/db/client.js';
const deferred=<T>()=>{let resolve!:(v:T)=>void,reject!:(e:Error)=>void;const promise=new Promise<T>((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
it('shares pending work, caches completed success for 15 seconds and returns independent DTOs',async()=>{
 let now=0,calls=0;const cache=keywordVideoCache<{rows:string[]}>({now:()=>now}),gate=deferred<{rows:string[]}>();
 const load=()=>{calls++;return gate.promise;};
 const a=cache({keyword:'AI'},undefined,load),b=cache({keyword:'AI'},undefined,load);
 await Promise.resolve();expect(calls).toBe(1);now=20000;gate.resolve({rows:['ok']});
 const first=await a;first.rows.push('mutated');expect((await b).rows).toEqual(['ok']);
 now=34999;expect((await cache({keyword:'AI'},undefined,load)).rows).toEqual(['ok']);expect(calls).toBe(1);
 now=35000;await cache({keyword:'AI'},undefined,load);expect(calls).toBe(2);
});
it('never caches rejected or explicitly unavailable work and releases pending slots',async()=>{
 const cache=keywordVideoCache<{status:string}>({maxPending:1,cacheable:v=>v.status!=='unavailable'});let calls=0;
 const load=async()=>{calls++;if(calls===1)throw new Error('temporary');return {status:calls===2?'unavailable':'ready'};};
 await expect(cache({keyword:'a'},undefined,load)).rejects.toThrow('temporary');
 expect((await cache({keyword:'a'},undefined,load)).status).toBe('unavailable');
 expect((await cache({keyword:'a'},undefined,load)).status).toBe('ready');
 await cache({keyword:'a'},undefined,load);expect(calls).toBe(3);
});
it('keys isolate exact terms, scalar types, arrays, scope, filters and cursors while normalizing ID sets',()=>{
 const key=keywordVideoCacheKey({keyword:'AI',tagid:'2,1,2',q:'%_',limit:'50'});
 expect(keywordVideoCacheKey({limit:'50',q:'%_',tagid:'1,2',keyword:'AI'})).toBe(key);
 for(const q of [{keyword:'ai'},{keyword:'AI '},{keyword:'AI',limit:50},{keyword:'AI',limit:['50']},{keyword:'AI',cursor:'abc'},{keyword:'AI',q:'different'}])expect(keywordVideoCacheKey(q)).not.toBe(key);
 expect(keywordVideoCacheKey({keyword:'AI'},'taxonomy')).not.toBe(keywordVideoCacheKey({keyword:'AI'}));
 expect(keywordVideoCacheKey({keyword:['a','b']})).not.toBe(keywordVideoCacheKey({keyword:['b','a']}));
 expect(()=>keywordVideoCacheKey({keyword:'AI',tagid:['1','2']})).toThrow();
});
it('bounds in-flight SQL, never evicts pending entries, and resumes after settle',async()=>{
 const cache=keywordVideoCache<number>({maxKeys:2,maxPending:2}),a=deferred<number>(),b=deferred<number>();let extra=0;
 const first=cache({keyword:'a'},undefined,()=>a.promise),second=cache({keyword:'b'},undefined,()=>b.promise);
 await expect(cache({keyword:'c'},undefined,async()=>++extra)).rejects.toBeInstanceOf(DataSourceUnavailable);expect(extra).toBe(0);
 const shared=cache({keyword:'a'},undefined,async()=>++extra);a.resolve(1);expect(await first).toBe(1);expect(await shared).toBe(1);
 expect(await cache({keyword:'c'},undefined,async()=>++extra)).toBe(1);b.resolve(2);await second;
});
it('uses ready-entry LRU eviction without invalidating pending work',async()=>{
 const cache=keywordVideoCache<number>({maxKeys:2,maxPending:2});let calls=0;
 const get=(keyword:string)=>cache({keyword},undefined,async()=>++calls);
 await get('a');await get('b');expect(await get('a')).toBe(1);await get('c');expect(await get('a')).toBe(1);await get('b');expect(calls).toBe(4);
});
it('enforces individual and aggregate budgets, while still serving oversized successful results',async()=>{
 const cache=keywordVideoCache<{value:string}>({maxBytes:1300,maxResultBytes:100});let calls=0;
 const get=(keyword:string,size:number)=>cache({keyword},undefined,async()=>{calls++;return {value:'x'.repeat(size)};});
 expect((await get('large',200)).value).toHaveLength(200);await get('large',200);expect(calls).toBe(2);
 await get('a',20);await get('b',20);await get('a',20);expect(calls).toBe(5);
});
it('report integration shares actual reader work only within one report instance',async()=>{
 let reads=0;const gate=deferred<Row[]>();
 const reader:Reader={async rows<T extends Row>(){reads++;return await gate.promise as T[];},async close(){}};
 const first=reports(reader),other=reports(reader);
 const a=first.videos({keyword:'AI'}),b=first.videos({keyword:'AI'});
 await new Promise(resolve=>setImmediate(resolve));expect(reads).toBe(1);gate.resolve([]);await Promise.all([a,b]);
 await first.videos({keyword:'AI'});expect(reads).toBe(1);
 await other.videos({keyword:'AI'});expect(reads).toBe(2);
 await first.videos({keyword:'AI',days:'1'});expect(reads).toBe(3);
});

it('counts repeated acyclic branches against budget while rejecting cyclic DTOs',async()=>{
 const cache=keywordVideoCache<unknown>({maxResultBytes:5000});let calls=0;
 const leaf={value:'x'.repeat(100)};let root:unknown=leaf;for(let i=0;i<8;i++)root={a:root,b:root};
 await cache({keyword:'dag'},undefined,async()=>{calls++;return root;});await cache({keyword:'dag'},undefined,async()=>{calls++;return root;});expect(calls).toBe(2);
 const cycle:any={};cycle.self=cycle;await cache({keyword:'cycle'},undefined,async()=>{calls++;return cycle;});await cache({keyword:'cycle'},undefined,async()=>{calls++;return cycle;});expect(calls).toBe(4);
 const result=await cache({keyword:'simple'},undefined,async()=>({a:leaf,b:leaf}));expect(result).toEqual({a:leaf,b:leaf});
});

it('reserves published ranking reads during archive saturation and invalidates both caches on publication',async()=>{
 const gate=deferred<Row[]>();let reads=0,revision='one';
 const reader:Reader={async rows<T extends Row>(){reads++;return await gate.promise as T[];},async close(){}};
 const trends={publication:()=>({revision}),videoPath:()=>undefined} as unknown as import('../src/trend-store.js').TrendStore;
 const service=reports(reader,()=>new Date('2027-01-02T12:00:00Z'),undefined,undefined,undefined,undefined,undefined,trends);
 const archive=Array.from({length:4},(_,i)=>service.videos({keyword:'term'+i}));
 await expect(service.videos({keyword:'overflow'})).rejects.toBeInstanceOf(DataSourceUnavailable);
 const q={keyword:'古巴',rankingPool:'early',since:'2027-01-01T12:00:00.000Z',until:'2027-01-02T12:00:00.000Z'};
 const ranked=service.videos(q);
 gate.resolve([]);await Promise.all([...archive,ranked]);
 await service.videos(q);expect(reads).toBe(5);
 revision='two';await service.videos(q);await service.videos({keyword:'term0'});expect(reads).toBe(7);
});

import {rankingMembership} from '../src/reports/ranking-membership.js';
import type {RankedPool} from '../src/reports/tag-ranked-pool.js';
it('keeps exact historical eligibility offline and expires unarchived memberships even under rate limiting',async()=>{
 const window={since:'2027-01-01T12:00:00.000Z',until:'2027-01-02T12:00:00.000Z'};
 const external={...window,since:'2027-01-01T11:00:00.000Z'};
 let time=Date.parse(window.until),calls=0;
 const store={publishedTags:(w:typeof window)=>w.since===window.since?[]:undefined} as unknown as import('../src/trend-store.js').TrendStore;
 const membership=rankingMembership(store,{load:async()=>{
   if(++calls>1)throw Error('429');
   return {entries:[{tag:'古巴'}],provenance:{expiresAt:new Date(time+1000).toISOString()}} as RankedPool;
 }},()=>new Date(time));
 expect((await membership(window)).size).toBe(0);expect(calls).toBe(0);
 expect(await membership(external)).toEqual(new Set(['古巴']));
 expect(await membership({...external})).toEqual(new Set(['古巴']));expect(calls).toBe(1);
 time+=1000;
 await expect(membership(external)).rejects.toBeInstanceOf(DataSourceUnavailable);
 expect((await membership(window)).size).toBe(0);expect(calls).toBe(2);
});

it('retries a crossing publication exactly once and shares the new cache with joining readers',async()=>{
 let revision=1,reads=0;
 const reader:Reader={async rows(){if(++reads===1){revision++;throw new DataSourceUnavailable();}return [];},async close(){}};
 const trends={publication:()=>({revision:String(revision)}),videoPath:()=>undefined} as unknown as import('../src/trend-store.js').TrendStore;
 const service=reports(reader,undefined,undefined,undefined,undefined,undefined,undefined,trends);
 const q={keyword:'古巴'};
 await Promise.all([service.videos(q),service.videos(q)]);
 await service.videos(q);expect(reads).toBe(2);
 reader.rows=async()=>{reads++;revision++;throw new DataSourceUnavailable();};
 await expect(service.videos({keyword:'歷史'})).rejects.toBeInstanceOf(DataSourceUnavailable);
 expect(reads).toBe(4);
});
