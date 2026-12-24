import assert from 'node:assert/strict';
import {createRequire,registerHooks} from 'node:module';
import {test} from 'node:test';
import type {ReactElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import type {VideoData} from './api';
import type {ReadApi} from '../components/people/observation-recovery';
import {wallLookups,wallRecord,type WallLookup} from './wall-sources';

const hook=registerHooks({resolve:(specifier,context,next)=>next(specifier,specifier==='server-only'?{...context,conditions:[...context.conditions,'react-server']}:context)});
const {WallSource,LiveWall}:typeof import('../components/LiveWall')=createRequire(import.meta.url)('../components/LiveWall');
hook.deregister();

const ids=['FixtureAa01','FixtureAa02','FixtureAa03','FixtureAa04','FixtureAa05'];
const data=(id:string,liveHistory=[{time:'2026-10-11T09:59:00.000Z',viewers:3,measured:true}])=>({liveHistory,video:{id,title:'合成：現場直播',channelId:7,channelTitle:'範例新聞',updatedAt:'2026-10-11T10:00:00.000Z'}}) as unknown as VideoData;
const ok=(value:VideoData)=>({ok:true as const,response:{data:value}});
const reader=(answer:(id:string)=>unknown)=>{const calls:string[]=[];return {calls,read:(async(path:string)=>{calls.push(path);return answer(path.split('/')[1]!);}) as unknown as ReadApi};};
const show=async(value?:WallLookup)=>renderToStaticMarkup(await WallSource({id:ids[0]!,label:'直播 1',lookup:value&&Promise.resolve(value)}) as ReactElement);

test('a wall reads each distinct video once, at most four, all started together',async()=>{
    const {calls,read}=reader(id=>ok(data(id)));
    const lookups=wallLookups(read,[ids[0]!,...ids]);
    assert.deepEqual(calls,ids.slice(0,4).map(id=>'videos/'+id));
    assert.equal(lookups.has(ids[4]!),false);
    assert.deepEqual(await lookups.get(ids[0]!),wallRecord(data(ids[0]!),ids[0]!));
});

test('only a 404 means not collected; failures, mismatches and late reads stay unchecked',async()=>{
    const answers:Record<string,()=>unknown>={
        [ids[0]!]:()=>({ok:false,status:404,code:'NOT_FOUND'}),[ids[1]!]:()=>({ok:false,status:503,code:'API_UNAVAILABLE'}),
        [ids[2]!]:()=>ok(data('OtherVideo1')),[ids[3]!]:()=>new Promise(()=>{}),
    };
    const states=await Promise.all(wallLookups(reader(id=>answers[id]!()).read,ids,20).values());
    assert.deepEqual(states,['missing','unchecked','unchecked','unchecked']);
    const thrown=wallLookups((async()=>{throw new Error('down');}) as unknown as ReadApi,[ids[0]!]);
    assert.equal(await thrown.get(ids[0]!),'unchecked');
});

test('a slot names its channel, title and observation time, or what is not known',async()=>{
    const found=await show(wallRecord(data(ids[0]!),ids[0]!)!);
    assert.match(found,/href="\/channels\/7"[^>]*>範例新聞<.*href="\/videos\/FixtureAa01"[^>]*>合成：現場直播<.*最後觀測 2026-10-11 17:59（台北時間）/);
    assert.match(await show(wallRecord(data(ids[0]!,[]),ids[0]!)!),/沒有直播觀測紀錄 · 資料最後記錄 2026-10-11 18:00/);
    assert.match(await show('missing'),/本站尚未收錄/);
    assert.doesNotMatch(await show('missing'),/<button/);
    for(const value of ['unchecked',undefined] as const)assert.match(await show(value),/尚未核對.*<button[^>]*>核對本站來源/);
});

test('the wall does not wait for its lookups and never loads a third party',async t=>{
    const calls:string[]=[];
    t.mock.method(globalThis,'fetch',async(input:string|URL|Request)=>{
        const url=String(input instanceof Request?input.url:input);calls.push(url);
        if(url.includes('/videos/'))return new Promise<Response>(()=>{});
        return Response.json({data:{title:'中國相關四窗直播',notes:[],tabs:[],streams:ids.slice(0,4).map((id,i)=>({id,label:`直播 ${i+1}`,slot:i+1}))},
            meta:{schemaVersion:1,timezone:'Asia/Taipei',coverage:{},warnings:[],requestedAt:'2026-10-11T05:00:00Z'}});
    });
    const html=renderToStaticMarkup(await LiveWall({apiPath:'live/walls/china',path:'/live/walls/china',search:{}}));
    assert.equal(html.match(/正在讀取本站收錄資料/g)?.length,4);
    assert.doesNotMatch(html,/<iframe/);
    assert.equal(calls.length,5);
    for(const url of calls)assert.equal(new URL(url).pathname.startsWith('/api/v1/'),true);
});
