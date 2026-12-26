import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {ChannelAdminRequest} from '../../../shared/channel-admin';
import {readChannelAdmin,requestOutcome,requestSummary,tagChange,tagString} from './channel-admin-client';

const names={tag:(id:number)=>({1:'社論',5:'泛藍'} as Record<number,string>)[id]??`#${id}`,channel:(uId:number)=>uId===3?'甲台':`頻道 #${uId}`};
const base={id:1,requestId:'3f2b8c1e-5d4a-4e6f-9a7b-1c2d3e4f5a6b',actor:'user:1',errorCode:null,result:null,createdAt:'2026-10-26T19:00:00.000Z',appliedAt:null};
const set=(over:Partial<ChannelAdminRequest>):ChannelAdminRequest=>({...base,kind:'set-tags',payload:{kind:'set-tags',uId:3,add:[5],remove:[1]},status:'pending',...over}as ChannelAdminRequest);

test('a request is described with the names the administrator sees',()=>{
 assert.equal(requestSummary(set({}),names),'甲台：加入 「泛藍」，移除 「社論」');
 assert.equal(requestSummary(set({payload:{kind:'set-tags',uId:9,add:[],remove:[1]}}),names),'頻道 #9：移除 「社論」');
 assert.equal(requestSummary(set({kind:'create-tag',payload:{kind:'create-tag',name:'新分類'}}),names),'新增分類「新分類」');
 assert.equal(requestSummary(set({kind:'add-channel',payload:{kind:'add-channel',source:'@abc.def',tags:[1,5]}}),names),'新增頻道 @abc.def，分類 「社論」、「泛藍」');
 assert.equal(requestSummary(set({kind:'add-channel',payload:{kind:'add-channel',source:'UCabcdefghijklmnopqrstuv',tags:[]}}),names),'新增頻道 UCabcdefghijklmnopqrstuv');
 assert.equal(requestSummary(set({kind:'add-channel',payload:{kind:'add-channel',source:'https://youtu.be/dQw4w9WgXc_',tags:[1]}}),names),'新增影片 https://youtu.be/dQw4w9WgXc_ 的頻道，分類 「社論」');
});

test('the outcome says whether it is waiting, applied or refused, and why',()=>{
 assert.match(requestOutcome(set({status:'pending'})),/等待套用/);
 assert.equal(requestOutcome(set({status:'failed',errorCode:'TAGS_TOO_LONG'})),'這個頻道的分類已滿（上限約 20 個）');
 assert.equal(requestOutcome(set({status:'failed',errorCode:null})),'未能套用');
 assert.equal(requestOutcome(set({status:'done',result:{added:[5],removed:[1]}})),'已套用（加入 1、移除 1）');
 assert.equal(requestOutcome(set({status:'done',result:{added:[],removed:[]}})),'沒有變動，分類本來就是這樣');
 assert.equal(requestOutcome(set({status:'done',kind:'add-channel',payload:{kind:'add-channel',source:'UCabcdefghijklmnopqrstuv',tags:[]},result:{uId:4155,created:true}})),'已新增為 #4155，統計與影片稍後補齊');
 assert.equal(requestOutcome(set({status:'done',kind:'add-channel',payload:{kind:'add-channel',source:'UCabcdefghijklmnopqrstuv',tags:[]},result:{uId:12,created:false}})),'已有此頻道（#12），沒有重複新增');
 const video={kind:'add-channel' as const,payload:{kind:'add-channel' as const,source:'https://youtu.be/dQw4w9WgXc_',tags:[]}};
 assert.equal(requestOutcome(set({...video,status:'done',result:{uId:4155,created:true,title:'新頻道',videoId:'dQw4w9WgXc_'}})),'已新增「新頻道」為 #4155，統計與影片稍後補齊');
 assert.equal(requestOutcome(set({...video,status:'done',result:{uId:12,created:false,title:'舊頻道',videoId:'dQw4w9WgXc_'}})),'已有此頻道「舊頻道」（#12），沒有重複新增');
 assert.equal(requestOutcome(set({...video,status:'failed',errorCode:'VIDEO_NOT_FOUND',result:{videoId:'dQw4w9WgXc_'}})),'找不到這部影片，可能已刪除、設為私人或尚未公開');
 assert.equal(requestOutcome(set({status:'done',kind:'create-tag',payload:{kind:'create-tag',name:'x'},result:{tagId:115,created:true}})),'已建立，編號 115');
 assert.equal(requestOutcome(set({status:'done',kind:'create-tag',payload:{kind:'create-tag',name:'x'},result:{tagId:115,created:false}})),'已有同名分類（#115）');
 // A result the worker never wrote must not break the row.
 assert.equal(requestOutcome(set({status:'done',result:null})),'沒有變動，分類本來就是這樣');
});

test('toggling categories yields the delta to send, nothing when unchanged, and a refusal when the column would overflow',()=>{
 assert.deepEqual(tagChange([1,2],[2,5]),{add:[5],remove:[1],problem:null});
 assert.deepEqual(tagChange([1,2],[2,1]),{add:[],remove:[],problem:'none'});
 assert.equal(tagString([1,12]),'[1][12]');
 const nearlyFull=Array.from({length:19},(_,i)=>100+i);
 assert.equal(tagChange([...nearlyFull,1],[...nearlyFull,1,2]).problem,'full');
 assert.equal(tagChange([...nearlyFull,1],[...nearlyFull,2]).problem,null);
});

test('video and live requests describe ingestion and channel tagging separately',()=>{
 for(const kind of ['add-video','add-live'] as const){
  const r=set({kind,payload:{kind,source:'https://youtu.be/abcdefghijk',tags:[1]}});
  assert.match(requestSummary(r,names),kind==='add-live'?/加入直播/:/加入影片/);
  assert.match(requestSummary(r,names),/頻道分類 「社論」/);
  assert.match(requestOutcome({...r,status:'done',result:{title:'測試影片'}}),/已收錄.*測試影片.*公開報表稍後更新/);
 }
});

test('refreshing tags preserves the unsaved delta and concurrent channel additions',async()=>{
 const {rebaseTagDraft}=await import('./channel-admin-client');
 assert.deepEqual(rebaseTagDraft([1,2],[2,3],[1,2,4]),[2,4,3]);
 assert.deepEqual(rebaseTagDraft([1,2],[1,2],[1,2,4]),[1,2,4]);
 assert.deepEqual(rebaseTagDraft([1,2],[2,3],[2,3]),[2,3]);
});


test('restoration history describes the explicit operation and provider refusal',()=>{
 const r=set({kind:'restore-live',payload:{kind:'restore-live',source:'https://youtu.be/KMMHw8rllic'}});
 assert.equal(requestSummary(r,names),'恢復直播追蹤 https://youtu.be/KMMHw8rllic');
 assert.match(requestOutcome({...r,status:'done'}),/已恢復直播追蹤/);
 assert.match(requestOutcome({...r,status:'failed',errorCode:'VIDEO_NOT_ACTIVE'}),/無法恢復追蹤/);
});

test('bookmarklet reads recover once from a transient failure without reloading or writing',async t=>{
 const path='/auth/admin/channels?view=directory';
 const calls=t.mock.method(globalThis,'fetch',async(input:string,init:RequestInit)=>{
  assert.equal(input,path);
  assert.equal(init.method,'GET');
  assert.equal(init.cache,'no-store');
  if(calls.mock.callCount()===0)return Response.json({error:{code:'ACCOUNT_UNAVAILABLE'}},{status:503});
  return Response.json({channels:[],tags:[]});
 });
 assert.deepEqual(await readChannelAdmin(path,new AbortController().signal),{channels:[],tags:[]});
 assert.equal(calls.mock.callCount(),2);
});

test('content reads stop after one network retry and honor cancellation, denials and backoff',async t=>{
 const path='/auth/admin/content?source=bvSi5G9pbz8';
 const calls=t.mock.method(globalThis,'fetch',async()=>{throw new TypeError('network');});
 await assert.rejects(readChannelAdmin(path,new AbortController().signal),{code:'ACCOUNT_UNAVAILABLE'});
 assert.equal(calls.mock.callCount(),2);
 for(const status of [400,403,429,503]){
  calls.mock.mockImplementation(async()=>new Response(null,{status,headers:status===503?{'Retry-After':'60'}:{}}));
  calls.mock.resetCalls();
  await assert.rejects(readChannelAdmin(path,new AbortController().signal));
  assert.equal(calls.mock.callCount(),1);
 }
 const controller=new AbortController();
 calls.mock.mockImplementation(async()=>{controller.abort();throw new TypeError('cancelled');});
 calls.mock.resetCalls();
 await assert.rejects(readChannelAdmin(path,controller.signal));
 assert.equal(calls.mock.callCount(),1);
});

test('content lookup keeps its cancellation signal across sequential source and provider reads',async t=>{
 const controller=new AbortController();
 const calls=t.mock.method(globalThis,'fetch',async()=>Response.json({matches:[]}));
 await readChannelAdmin('/auth/admin/content?source=bvSi5G9pbz8',controller.signal);
 assert.equal(calls.mock.calls[0].arguments[1]?.signal,controller.signal);
});
