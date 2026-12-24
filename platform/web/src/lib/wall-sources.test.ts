import assert from 'node:assert/strict';
import {createRequire,registerHooks} from 'node:module';
import {test} from 'node:test';
import type {ReactElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import type {VideoData} from './api';
import {wallRecord} from './wall-sources';
import type {LiveWallRecord} from '../../../api/src/contracts';

const hook=registerHooks({resolve:(specifier,context,next)=>next(specifier,specifier==='server-only'?{...context,conditions:[...context.conditions,'react-server']}:context)});
const {WallSource,LiveWall}:typeof import('../components/LiveWall')=createRequire(import.meta.url)('../components/LiveWall');
hook.deregister();

const ids=['FixtureAa01','FixtureAa02','FixtureAa03','FixtureAa04','FixtureAa05'];
const data=(id:string,liveHistory=[{time:'2026-10-11T09:59:00.000Z',viewers:3,measured:true}])=>({liveHistory,video:{id,title:'合成：現場直播',channelId:7,channelTitle:'範例新聞',updatedAt:'2026-10-11T10:00:00.000Z'}}) as unknown as VideoData;
const show=(record?:LiveWallRecord|null)=>renderToStaticMarkup(WallSource({id:ids[0]!,label:'直播 1',record}) as ReactElement);
const found:LiveWallRecord={title:'合成：現場直播',channelId:7,channelTitle:'範例新聞',liveAt:'2026-10-11T09:59:00.000Z',updatedAt:'2026-10-11T10:00:00.000Z'};

test('a manual check accepts only the record of that video',()=>{
    assert.deepEqual(wallRecord(data(ids[0]!),ids[0]!),{id:ids[0],...found});
    assert.equal(wallRecord(data('OtherVideo1'),ids[0]!),null);
});

test('a slot names its channel, title and observation time, or what is not known',()=>{
    assert.match(show(found),/href="\/channels\/7"[^>]*>範例新聞<.*href="\/videos\/FixtureAa01"[^>]*>合成：現場直播<.*最後觀測 2026-10-11 17:59（台北時間）/);
    assert.match(show({...found,liveAt:null}),/沒有直播觀測紀錄 · 資料最後記錄 2026-10-11 18:00/);
    assert.match(show(null),/本站尚未收錄/);
    assert.doesNotMatch(show(null),/<button/);
    // The API leaves the field out when its read failed: that is never "not collected".
    assert.match(show(),/尚未核對.*<button[^>]*>核對本站來源/);
});

test('the wall reads once, without per-video requests or a third party',async t=>{
    const calls:string[]=[];
    t.mock.method(globalThis,'fetch',async(input:string|URL|Request)=>{
        calls.push(String(input instanceof Request?input.url:input));
        return Response.json({data:{title:'中國相關四窗直播',notes:[],tabs:[],streams:ids.slice(0,4).map((id,i)=>({id,label:`直播 ${i+1}`,slot:i+1,...(i===0?{record:found}:i===1?{record:null}:{})}))},
            meta:{schemaVersion:1,timezone:'Asia/Taipei',coverage:{},warnings:[],requestedAt:'2026-10-11T05:00:00Z'}});
    });
    const html=renderToStaticMarkup(await LiveWall({apiPath:'live/walls/china',path:'/live/walls/china',search:{}}));
    assert.deepEqual(calls.map(url=>new URL(url).pathname),['/api/v1/live/walls/china']);
    assert.match(html,/範例新聞.*本站尚未收錄.*核對本站來源/s);
    assert.doesNotMatch(html,/<iframe/);
});
