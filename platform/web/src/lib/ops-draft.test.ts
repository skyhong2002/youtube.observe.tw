import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {PendingLookups} from '../app/ops/ingestion/console';
import {TagEditor,refreshedChannels} from '../app/admin/ChannelTools';
import {createTagDrafts} from '../app/admin/tag-drafts';
import {confirmedQueue,afterEdit,opsMessage,previewPassed,startStep,withOutcome,withSubmission,type Outcome} from '../app/ops/ingestion/messages';

const lost:Outcome={step:'run',failed:true,unknown:true,text:opsMessage(new TypeError(),true)};
const accepted:Outcome={step:'run',failed:false,text:'佇列已接受'};

test('S10: checking parameters never overwrites a lost enqueue answer or claims the job is unqueued',()=>{
 const sent=withSubmission({},'ai.daily','run-1',lost);
 const checking=startStep(sent,'preview');
 assert.equal(checking.unresolved?.size,1);
 const checked=withOutcome(checking,previewPassed({queueWrites:0}));
 assert.match(checked.preview!.text,/參數檢查通過/);
 assert.doesNotMatch(checked.preview!.text,/沒有加入佇列|尚未加入佇列|加入背景佇列/);
 assert.match([...checked.unresolved!.values()][0]!.text,/無法確認是否已加入佇列.*ai\.daily.*執行編號 run-1/);
 const invalid=withOutcome(startStep(checked,'preview'),{step:'preview',failed:true,text:'無法驗證'});
 assert.equal(invalid.unresolved,sent.unresolved);
 assert.equal(afterEdit(invalid).unresolved,sent.unresolved);
 assert.equal(startStep(checked,'run').preview,undefined);
});

test('S10: only a confirmed retry of the matching execution settles its warning',()=>{
 const first=withSubmission({},'ai.daily','run-1',lost);
 const second=withSubmission(afterEdit(first),'ai.daily','run-2',lost);
 const other=withSubmission(afterEdit(second),'ai.channel','run-1',accepted);
 assert.equal(other.unresolved?.size,2);
 const rejected=withOutcome(startStep(other,'run'),{step:'run',failed:true,text:'憑證不正確'});
 assert.equal(rejected.unresolved?.size,2);
 const retry=withSubmission(startStep(rejected,'run'),'ai.daily','run-1',accepted);
 assert.equal(retry.unresolved?.size,1);
 assert.match([...retry.unresolved!.values()][0]!.text,/run-2/);
 assert.equal(retry.run,accepted);
});

test('S11: saving locks all category choices only for that channel, including on reopen',()=>{
 const drafts=createTagDrafts(),saving=new Set([1]),accepted=new Set<number>(),noop=()=>{};
 const tags=[{id:10,name:'新聞'},{id:20,name:'體育'}];
 const draft={base:[],wanted:new Set([10])};
 drafts.keep(1,draft);
 drafts.keep(2,{base:[],wanted:new Set([20])});
 const editor=(channelId:number)=>renderToStaticMarkup(createElement(TagEditor,{
  channel:{channelId,channelTitle:'測試',youtubeChannelId:'test',status:'active',tags:[],subscribers:null,videos:null,weekVideos:0,latestVideoAt:null,statsAt:null,addedAt:null},
  tags,drafts,saving,accepted,onSaving:noop,onQueued:noop,onDetachedError:noop
 }));
 const options=(id:number)=>editor(id).match(/<button [^>]*aria-pressed="(?:true|false)"[^>]*>/g)??[];
 const pending=options(1);
 assert.equal(pending.length,2);
 for(const button of pending)assert.match(button,/ disabled=""/);
 assert.match(pending[0]!,/aria-pressed="true"/);
 assert.match(editor(1),/送出中/);
 for(const button of options(2))assert.doesNotMatch(button,/ disabled=""/);
 assert.deepEqual(options(1),pending);
 saving.delete(1);
 accepted.add(1);
 assert.match(editor(1),/已送出，等待套用/);
 for(const button of options(1))assert.match(button,/ disabled=""/);
 for(const button of options(2))assert.doesNotMatch(button,/ disabled=""/);
 accepted.clear();
 for(const button of options(1))assert.doesNotMatch(button,/ disabled=""/);
 drafts.drop(1,draft);
 assert.match(options(2)[1]!,/aria-pressed="true"/);
});

test('queue status resolves just the corresponding uncertain execution, including after a lost retry',()=>{
 const first=withSubmission({},'ai.daily','one',{...lost,queueId:'a'});
 const second=withSubmission(first,'ai.daily','two',{...lost,queueId:'b'});
 const retried=withSubmission(second,'ai.daily','one',lost);
 const confirmed=confirmedQueue(retried,'a',{step:'queue',failed:false,text:'已完成'});
 assert.equal(confirmed.unresolved?.size,1);
 assert.equal([...confirmed.unresolved!.values()][0].queueId,'b');
 assert.equal(confirmed.queue?.text,'已完成');
 assert.equal(withSubmission(confirmed,'ai.daily','two',{step:'run',failed:true,text:'先前執行失敗'}).unresolved?.size,0);
});

test('a channel is released only by the list requested after its settlement, or a later list',()=>{
 const waiting=new Map([[9,2],[10,4]]);
 assert.deepEqual([...refreshedChannels(waiting,1)],[]);
 assert.deepEqual([...refreshedChannels(waiting,2)],[9]);
 assert.deepEqual([...refreshedChannels(waiting,5)],[9,10]);
});

test('unresolved runs keep independent lookups across changes to the active draft',()=>{
 const first=withSubmission({},'ai.daily','one',{...lost,queueId:'a'});
 const outcomes=afterEdit(withSubmission(first,'ai.daily','two',{...lost,queueId:'b'}));
 const html=renderToStaticMarkup(createElement(PendingLookups,{outcomes,disabled:false,lookup:()=>{}}));
 assert.equal(html.match(/更新佇列狀態/g)?.length,2);
 assert.match(html,/更新佇列狀態.*編號 one.*更新佇列狀態.*編號 two/);
});
