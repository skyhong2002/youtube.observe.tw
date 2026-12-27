import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createElement,isValidElement,type ReactElement,type ReactNode} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import type {AccountSave,AccountSession} from '../../../shared/account-contracts';
import {safeNext as callbackNext} from '../../../api/src/auth/config';
import {AccountError,accountFetch,outcomeUnknown,safeNext} from './account-client';
import {parseStatus} from './keyword-review-client';
import {LoginView} from '../app/login/LoginPanel';
import {adminTabs} from '../app/admin/AdminTabs';
import {EditorialConsole} from '../app/admin/editorial/console';
import {EditorialError,executeRetry,latestRequest,missingFields,type Draft} from '../app/admin/editorial/command';
import {GateNotice,GateSummary,NotAppliedBadge} from '../app/admin/keywords/review-details';
import {RankingExclusionsView} from '../app/admin/keywords/ranking-exclusions';
import {daysHeading} from '../app/admin/quota/Quota';
import {createTagDrafts,saveTags} from '../app/admin/tag-drafts';
import {AccountCell} from '../app/admin/users/Users';
import {undoMessage} from '../app/my/saved/Saved';
import {parseIssuedFeed,settledText,unconfirmed} from '../app/my/settings/feed-status';
import {OpsError,afterEdit,startStep,submissionUnknown,withOutcome,type Outcomes} from '../app/ops/ingestion/messages';
import {restoreSave} from '../components/reader/restore-save';

// De-identified fixtures only; nothing here reaches a server.
const render=(element:ReactElement)=>renderToStaticMarkup(element),noop=()=>{};
const session:AccountSession={enabled:true,csrfToken:'csrf-fixture',user:{id:1,email:'person@example.test',name:'測試帳號',picture:null,role:'admin',adminSource:'granted'}};
function deferred<T=void>(){let resolve!:(value:T)=>void,reject!:(error:unknown)=>void;const promise=new Promise<T>((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};}

test('S1: a preview answered after a field changed, or after a newer preview, is dropped',async()=>{
 const previews=latestRequest(),shown:string[]=[];
 const ask=async(answer:Promise<string>)=>{const attempt=previews.begin(),value=await answer;if(attempt.isCurrent())shown.push(value);return attempt;};
 const first=deferred<string>(),edited=ask(first.promise);previews.cancel();first.resolve('事件甲');
 assert.equal((await edited).signal.aborted,true);assert.deepEqual(shown,[]);
 const slow=deferred<string>(),fast=deferred<string>(),a=ask(slow.promise),b=ask(fast.promise);fast.resolve('事件丙');await b;slow.resolve('事件乙');
 assert.equal((await a).signal.aborted,true);assert.deepEqual(shown,['事件丙']);
});
test('S1: only an unconfirmed execution offers the same request again',()=>{
 for(const lost of [new DOMException('timeout','TimeoutError'),new TypeError('fetch failed'),new AccountError('ACCOUNT_UNAVAILABLE'),new EditorialError('EDITORIAL_FAILED',500),new EditorialError('EDITORIAL_UNAVAILABLE',503)])assert.equal(executeRetry(lost),'uncertain');
 for(const busy of [new EditorialError('WRITER_BUSY',409),new EditorialError('RATE_LIMITED',429)])assert.equal(executeRetry(busy),'later');
 for(const refused of [new EditorialError('PREVIEW_CHANGED',409),new EditorialError('EXECUTION_GATED',403)])assert.equal(executeRetry(refused),'no');
});
test('editorial names every missing required field, and its controls have visible borders',()=>{
 const empty:Draft={action:'create',id:'',target:'',title:' ',channel:'',reason:'',sources:[],selected:[]};
 assert.deepEqual(missingFields(empty),['事件名稱','至少一個來源','異動理由']);
 assert.deepEqual(missingFields({...empty,action:'merge',reason:'r'}),['事件','合併到的事件']);
 assert.deepEqual(missingFields({...empty,action:'split',id:'x',title:'t',reason:'r'}),['要移至新事件的來源']);
 assert.deepEqual(missingFields({...empty,action:'candidate.submit',reason:'r'}),['頻道名稱','YouTube 頻道 ID']);
 assert.deepEqual(missingFields({...empty,action:'candidate.approve',id:'x',reason:'r'}),[]);
 assert.deepEqual(missingFields({...empty,title:'t',reason:'r',sources:[{kind:'video',sourceId:'abcdefghijk'}]}),[]);
 const html=render(createElement(EditorialConsole,{access:{mode:'session',session}}));
 for(const control of html.match(/<(?:select|input|textarea)[^>]*>/g)!)assert.match(control,/class="[^"]*border-zinc-300/);
 for(const label of ['審核動作','事件名稱','異動理由','加入確切來源'])assert.match(html,new RegExp(label+'<span[^>]*>（必填）'));
 assert.match(html,/預覽前還需要：事件名稱、至少一個來源、異動理由。/);assert.doesNotMatch(html,/即將執行/);
});
test('the hidden editorial page marks its own tab; other pages do not advertise it',()=>{
 assert.equal(adminTabs('/admin/editorial').at(-1)?.[1],'事件與頻道審核');assert.equal(adminTabs('/admin/users').some(([href])=>href==='/admin/editorial'),false);
});

test('S2: the video refresh control can read, queue and cancel, for a valid video ID only',async()=>{
 const calls:string[]=[],fetcher=(async(path,init)=>{calls.push(init?.method+' '+path);return Response.json({eligible:true,request:null});}) as typeof fetch;
 const path='/auth/admin/video-refresh/aB-_efghijk',body={requestId:'abababab-abab-4bab-abab-abababababab'};
 await accountFetch(path,session,{},fetcher);await accountFetch(path,session,{method:'POST',body},fetcher);await accountFetch(path,session,{method:'DELETE',body},fetcher);
 assert.deepEqual(calls,['GET '+path,'POST '+path,'DELETE '+path]);
 for(const bad of ['short','abcdefghijkl','abcdefghij%','../users/123','abcdefghijk/x','abcdefghijk?x=1','abcdefghijk\n',''])await assert.rejects(accountFetch('/auth/admin/video-refresh/'+bad,session,{},fetcher),{code:'INVALID_REQUEST'},bad);
 await assert.rejects(accountFetch(path,session,{method:'PUT',body},fetcher),{code:'INVALID_REQUEST'});
 await assert.rejects(accountFetch(path,null,{method:'POST',body},fetcher),{code:'SIGN_IN_REQUIRED'});assert.equal(calls.length,3);
});

const unsafe=['/auth','/auth/google','/AUTH/google?next=/my','/x/../auth/google','/./auth/google','/%2e%2e/auth/me','/%61uth/google','/x/..//outside.test','/%2f%2foutside.test','/a%5cb','/a%0ab','/%','//outside.test','https://outside.test','/\\outside.test','/a\n','/'+'a'.repeat(512),''];
const safe=['/my','/','/videos/abcdefghijk?days=7#top','/keywords/交通/videos','/authors','/x/../videos','/search?q=/auth/google'];
test('S3: login applies the callback rules and yields the same normalized address',()=>{
 for(const next of unsafe){assert.equal(safeNext(next),'/my',next);assert.equal(callbackNext(next),'/my',next);}
 for(const next of safe){assert.equal(safeNext(next),callbackNext(next),next);assert.notEqual(safeNext(next),next==='/my'?'':'/my');assert.equal(safeNext(safeNext(next)),safeNext(next));}
});
const findAll=(node:ReactNode):ReactElement<{href?:string;prefetch?:boolean;children?:ReactNode}>[]=>Array.isArray(node)?node.flatMap(findAll):isValidElement<{children?:ReactNode}>(node)?[node,...findAll(node.props.children)]:[];
test('S3: a signed-in visitor never gets, or prefetches, a link into /auth',()=>{
 const links=(next:string)=>findAll(LoginView({state:{session,loading:false,error:''},next})).filter(e=>typeof e.props.href==='string');
 for(const next of unsafe)assert.deepEqual(links(next).map(e=>e.props.href),['/my'],next);
 const target=links('/x/../videos').find(e=>e.props.href==='/videos');assert.equal(target?.props.prefetch,false);
});

test('S4: a save answered after switching channels leaves the open editor alone',async()=>{
 const log:string[]=[],request=deferred();let open=true;
 const steps={send:()=>request.promise,isOpen:()=>open,onQueued:()=>log.push('queued'),onSent:()=>log.push('closed'),onError:()=>log.push('error'),onDetachedError:()=>log.push('notice')};
 const pending=saveTags(steps);open=false;request.resolve();await pending;assert.deepEqual(log,['queued']);
 log.length=0;await saveTags({...steps,send:async()=>{throw new Error();}});assert.deepEqual(log,['notice']);
 log.length=0;open=true;await saveTags({...steps,send:async()=>undefined});assert.deepEqual(log,['queued','closed']);
 log.length=0;await saveTags({...steps,send:async()=>{throw new Error();}});assert.deepEqual(log,['error']);
});
test('S4: unsaved categories survive a switch and follow changes made elsewhere',()=>{
 const drafts=createTagDrafts(),a={base:[1,2],wanted:new Set([2,3])},b={base:[5],wanted:new Set([5,6])};
 drafts.keep(1,a);drafts.keep(2,b);drafts.drop(1,a);
 assert.deepEqual([...drafts.open(1,[1,2]).wanted],[1,2]);assert.deepEqual([...drafts.open(2,[5]).wanted],[5,6]);
 // Someone else added 9 meanwhile: the kept edit still only adds 6.
 assert.deepEqual([...drafts.open(2,[5,9]).wanted],[5,9,6]);
 // Edited again while the first version was on its way: the newer edit is not forgotten.
 const newer={base:[5],wanted:new Set([5,7])};drafts.keep(2,newer);drafts.drop(2,b);assert.deepEqual([...drafts.open(2,[5]).wanted],[5,7]);
});

test('S6: a lost RSS answer must be read again, and the reading says what happened',()=>{
 const on={active:true,createdAt:'2026-12-01T00:00:00.000Z'},off={active:false,createdAt:null},renewed={active:true,createdAt:'2026-12-23T00:00:00.000Z'};
 assert.deepEqual(unconfirmed(new AccountError('ACCOUNT_UNAVAILABLE'),'POST',on),{method:'POST',before:on});assert.equal(outcomeUnknown(new TypeError('x')),true);
 for(const code of ['RATE_LIMITED','CSRF_REJECTED','SIGN_IN_REQUIRED'])assert.equal(unconfirmed(new AccountError(code),'DELETE',on),null,code);
 assert.match(settledText({method:'POST',before:on},on),/沒有更換，原本的網址仍然有效/);assert.match(settledText({method:'POST',before:on},renewed),/已經建立，但沒有傳到這裡[\s\S]*再換一個/);
 assert.match(settledText({method:'POST',before:off},off),/沒有建立成功/);assert.match(settledText({method:'POST',before:off},renewed),/已經建立/);
 assert.match(settledText({method:'DELETE',before:on},off),/已停用/);assert.match(settledText({method:'DELETE',before:on},on),/沒有生效，現有網址仍然有效/);
 for(const bad of [null,{},{url:'',createdAt:'x'},{url:1,createdAt:'x'}])assert.equal(parseIssuedFeed(bad),null);
});

const save=(note:string):AccountSave=>({kind:'video',target:'abcdefghijk',label:'甲影片',url:'/videos/abcdefghijk',available:true,sourceChannel:null,note,createdAt:'2026-12-01T00:00:00.000Z',updatedAt:'2026-12-01T00:00:00.000Z'});
test('S7: undo only inserts a missing save and uses the note returned by the transaction',async()=>{
 const old=save('舊註記'),other=save('新註記');
 assert.equal(await restoreSave(old,async body=>{
  assert.deepEqual(body,{kind:old.kind,target:old.target,note:old.note,saved:true,ifAbsent:true});
  return [old];
 }),null);
 assert.equal(await restoreSave(old,async()=>[other]),other);
 await assert.rejects(restoreSave(old,async()=>[{...old,target:'zzzzzzzzzzz'}]),{code:'ACCOUNT_UNAVAILABLE'});
 await assert.rejects(restoreSave(old,async()=>{throw new AccountError('SIGN_IN_REQUIRED');}),{code:'SIGN_IN_REQUIRED'});
 assert.match(undoMessage(save('舊註記'),true),/保留那邊目前的註記[\s\S]*「舊註記」/);assert.match(undoMessage(save('舊註記'),false),/復原會一併還原註記/);
});

test('S8: reading history or the queue keeps the submission result and its warning',()=>{
 const sent:Outcomes=withOutcome({},{step:'run',failed:true,unknown:true,text:'無法確認是否已加入佇列'});
 assert.equal(startStep(sent,'history').run,sent.run);assert.equal(startStep(sent,'queue').run,sent.run);
 const read=withOutcome(startStep(sent,'history'),{step:'history',failed:true,text:'讀不到'});assert.equal(read.run,sent.run);assert.equal(read.history?.text,'讀不到');
 assert.deepEqual(afterEdit(read),{run:sent.run});assert.deepEqual(afterEdit({run:{step:'run',failed:false,text:'通過'}}),{});
 assert.deepEqual(startStep(withOutcome(sent,{step:'queue',failed:false,text:'等待'}),'run'),{});
 for(const lost of [new DOMException('x','TimeoutError'),new OpsError('',502),new OpsError('SUBMISSION_UNOBSERVED',409),new OpsError('QUEUE_SUBMISSION_FAILED',503)])assert.equal(submissionUnknown(lost),true);
 for(const refused of [new OpsError('EXECUTION_GATED',403),new OpsError('OPS_DISABLED',503),new OpsError('',400)])assert.equal(submissionUnknown(refused),false);
});

test('accounts show the email on phones, with or without a name',()=>{
 const cell=(name:string|null)=>render(createElement(AccountCell,{row:{name,email:'a.very.long.address@example.test',picture:null,createdAt:'2026-12-01T00:00:00.000Z'}}));
 for(const html of [cell('讀者甲'),cell(null)]){assert.match(html,/<span class="[^"]*max-sm:line-clamp-2[^"]*">a\.very\.long\.address@example\.test<\/span>/);assert.doesNotMatch(html,/max-sm:hidden/);}
 assert.match(cell(null),/未設定名稱/);
});
test('quota never announces the last 0 days',()=>{assert.equal(daysHeading(0),'每日用量');assert.equal(daysHeading(7),'最近 7 天');});
test('keyword review separates the general rule from what this environment does now',()=>{
 const status=(writeEnabled:boolean,overlay:boolean)=>render(createElement(GateSummary,{info:parseStatus({enabled:true,writeEnabled,schemaReady:true,status:'ready',phase:overlay?'ranking-display-applied':'review-record-only',applied:false,applicationStatus:'not-applied',rankingOverlayEnabled:overlay})}));
 assert.match(render(createElement(NotAppliedBadge)),/一般規則：[\s\S]*以「目前狀態」為準/);
 const off=status(false,false);assert.match(off,/目前狀態<\/h2>/);assert.match(off,/現在不能新增決定/);assert.match(off,/不會改變熱門標籤排行/);assert.doesNotMatch(off,/正在影響/);
 const on=status(true,true);assert.match(on,/正在影響熱門標籤排行/);assert.doesNotMatch(on,/現在不能|不會改變/);
 assert.doesNotMatch(render(createElement(RankingExclusionsView,{rows:[],busy:null})),/按「排除」/);assert.match(render(createElement(RankingExclusionsView,{rows:[],busy:null,onRestore:noop})),/按「排除」/);
 assert.match(render(createElement(GateNotice,{state:{kind:'status-error',message:'無法讀取目前狀態與覆核紀錄。'}})),/role="alert"[^>]*text-red-700/);
});
