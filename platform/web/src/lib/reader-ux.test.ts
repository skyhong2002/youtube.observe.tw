import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createElement,Fragment,type ReactElement,type ReactNode} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {ImageConfigContext} from 'next/dist/shared/lib/image-config-context.shared-runtime';
import {imageConfigDefault} from 'next/dist/shared/lib/image-config';
import config from '../../next.config';
import type {AccountFeed,AccountFollow,AccountSave,AccountSession} from '../../../shared/account-contracts';
import {gateNotice} from '../app/my/ReaderGate';
import {FeedEmpty,FeedList} from '../app/my/MyFeed';
import {FollowingRow} from '../app/my/following/Following';
import {SavedRow} from '../app/my/saved/Saved';
import {LoginView} from '../app/login/LoginPanel';
import ConfirmPanel from '../components/reader/ConfirmPanel';
import OneTimeSecret from '../components/reader/OneTimeSecret';
import ToggleButton from '../components/reader/ToggleButton';
import UndoNotice from '../components/reader/UndoNotice';
import {ErrorNotice} from '../components/reader/StateNotice';
import {button,field,primary,textButton} from '../components/reader/styles';
import {KeyLine,keyName} from '../app/my/settings/ApiKeys';
import {OptOutView,privacySignal,type OptOutState} from '../app/observe/opt-out/OptOutPanel';

// De-identified fixtures only; nothing here reaches a server.
const render=(element:ReactElement)=>renderToStaticMarkup(createElement(ImageConfigContext.Provider,{value:{...imageConfigDefault,...config.images}},element));
const noop=()=>{};
const account=(role:'reader'|'admin'):AccountSession=>({enabled:true,csrfToken:'csrf-fixture',user:{id:1,email:'person@example.test',name:'測試帳號',picture:null,role,adminSource:role==='admin'?'granted':null}});
const state=(session:AccountSession|null,over:{loading?:boolean;error?:string}={})=>({session,loading:false,error:'',...over});
const signedOut:AccountSession={enabled:true,user:null,csrfToken:null};
const gate=(value:ReturnType<typeof state>,admin=false,next='/my')=>{const notice=gateNotice(value,next,admin,noop);return notice===null?null:render(createElement(Fragment,null,notice as ReactNode));};

test('the gate opens only for a verified session of the right role',()=>{
 assert.equal(gate(state(account('reader'))),null);
 assert.equal(gate(state(account('admin')),true,'/admin'),null);
 // A background refresh keeps an already verified page open.
 assert.equal(gate(state(account('reader'),{loading:true})),null);
 for(const closed of [state(null,{loading:true}),state(null,{error:'登入服務暫時無法使用。'}),state(null),state({enabled:false,user:null,csrfToken:null}),state(signedOut)])for(const admin of [false,true])assert.ok(gate(closed,admin),JSON.stringify(closed));
 assert.ok(gate(state(account('reader')),true,'/admin'));
});
test('each closed gate says why and offers a way on',()=>{
 assert.match(gate(state(null,{loading:true}))!,/role="status"[^>]*>載入中/);
 const failed=gate(state(null,{error:'登入服務暫時無法使用。'}))!;assert.match(failed,/role="alert"[^>]*>登入服務暫時無法使用。<\/p><button type="button"[^>]*>重試/);assert.match(failed,/href="\/"/);
 assert.match(gate(state({enabled:false,user:null,csrfToken:null}))!,/尚未開放[\s\S]*href="\/"/);
 const reader=gate(state(signedOut),false,'/my/saved')!;assert.match(reader,/href="\/auth\/google\?next=%2Fmy%2Fsaved"/);assert.match(reader,/收藏影片/);
 const admin=gate(state(signedOut),true,'/admin/users')!;assert.match(admin,/href="\/auth\/google\?next=%2Fadmin%2Fusers"/);assert.match(admin,/只開放給管理員/);assert.doesNotMatch(admin,/我的動態|收藏影片/);
 const denied=gate(state(account('reader')),true,'/admin')!;assert.match(denied,/role="alert"/);assert.match(denied,/需要管理員身分/);assert.match(denied,/person@example\.test/);assert.match(denied,/href="\/my"/);assert.match(denied,/改用其他帳號登入/);assert.doesNotMatch(denied,/csrf-fixture/);
});
test('login keeps the original destination and rejects unsafe ones',()=>{
 const view=(next:string|undefined,session:AccountSession|null,over:{loading?:boolean;error?:string}={},error?:string)=>render(createElement(LoginView,{state:state(session,over),next,error,onRetry:noop}));
 const out=view('/videos/abcdefghijk',signedOut);assert.match(out,/next=%2Fvideos%2Fabcdefghijk/);assert.match(out,/登入後會回到你原本的頁面/);
 const inside=view('/videos/abcdefghijk',account('reader'));assert.match(inside,/href="\/videos\/abcdefghijk"[^>]*>繼續前往原本的頁面/);assert.match(inside,/href="\/my"/);
 for(const next of ['https://outside.test','//outside.test','/auth/google',undefined]){const html=view(next,account('reader'));assert.doesNotMatch(html,/outside|繼續前往|href="\/auth/);assert.match(html,/href="\/my"/);}
 assert.match(view('/my',null,{error:'登入服務暫時無法使用。'}),/<button type="button"[^>]*>重試/);
});
test('login failures use known wording, never the raw code, and go away once signed in',()=>{
 const view=(error:string,session:AccountSession|null=signedOut)=>render(createElement(LoginView,{state:state(session),error}));
 assert.match(view('cancelled'),/role="status"[^>]*>已取消登入/);
 assert.match(view('state'),/role="alert"[^>]*>登入驗證已過期/);
 for(const code of ['constructor','toString','raw-provider-detail']){const html=view(code);assert.match(html,/登入未完成/);assert.doesNotMatch(html,new RegExp(code));}
 assert.doesNotMatch(view('failed',account('reader')),/role="alert"|暫時無法完成/);
});
const feed:AccountFeed={period:{from:'2026-12-16T00:00:00.000Z',to:'2026-12-23T00:00:00.000Z'},coverage:{vocabularyVersion:'v1',status:'available',limit:50},items:[{kind:'video',target:'abcdefghijk',title:'很長的影片標題'.repeat(12),url:'/videos/abcdefghijk',publishedAt:'2026-12-22T00:00:00.000Z',updatedAt:null}]};
test('an empty feed separates "follows nothing" from "nothing new"',()=>{
 const none=render(createElement(FeedEmpty,{followCount:0}));assert.match(none,/還沒有追蹤任何來源/);assert.match(none,/href="\/channels"/);assert.match(none,/href="\/keywords"/);
 const quiet=render(createElement(FeedEmpty,{followCount:3}));assert.match(quiet,/沒有符合追蹤條件的動態/);assert.match(quiet,/目前追蹤 3 個來源/);assert.match(quiet,/href="\/my\/following"/);
 // An unread follow list must not be reported as an empty one.
 const unknown=render(createElement(FeedEmpty,{followCount:null}));assert.doesNotMatch(unknown,/還沒有追蹤|目前追蹤/);
});
test('feed rows stack on phones so a long title keeps the full width',()=>{
 assert.match(render(createElement(FeedList,{feed})),/flex flex-col items-start gap-2 sm:flex-row/);
});
const follow=(over:Partial<AccountFollow>={}):AccountFollow=>({kind:'channel',target:'7',label:'甲頻道',url:'/channels/7',available:true,avatar:null,createdAt:'2026-12-01T00:00:00.000Z',...over});
const save=(over:Partial<AccountSave>={}):AccountSave=>({kind:'video',target:'abcdefghijk',label:'甲影片',url:'/videos/abcdefghijk',available:true,sourceChannel:null,note:'',createdAt:'2026-12-01T00:00:00.000Z',updatedAt:'2026-12-01T00:00:00.000Z',...over});
test('row actions name their item, and unavailable sources are not linked',()=>{
 const row=render(createElement(FollowingRow,{item:follow(),onRemoved:noop}));assert.match(row,/取消追蹤<span class="sr-only">「甲頻道」/);assert.match(row,/href="\/channels\/7"/);assert.doesNotMatch(row,/aria-expanded/);
 const gone=render(createElement(FollowingRow,{item:follow({available:false,label:''}),onRemoved:noop}));assert.match(gone,/來源目前無法使用/);assert.doesNotMatch(gone,/href="/);assert.match(gone,/aria-expanded="false"/);
 const kept=render(createElement(SavedRow,{item:save({note:'重點\n第二行'}),onRemoved:noop}));assert.match(kept,/修改註記<span class="sr-only">：甲影片/);assert.match(kept,/取消收藏<span class="sr-only">：甲影片/);assert.match(kept,/whitespace-pre-wrap/);
 const lost=render(createElement(SavedRow,{item:save({available:false}),onRemoved:noop}));assert.match(lost,/恢復前不能修改註記/);assert.match(lost,/disabled=""[^>]*>加註記/);assert.doesNotMatch(lost,/href="/);
});
test('follow and save toggles stay focusable while busy and expose their state',()=>{
 const props={on:true,busy:false,ready:true,text:'已收藏',label:'甲影片',error:'',onToggle:noop};
 const idle=render(createElement(ToggleButton,props));assert.match(idle,/aria-pressed="true"/);assert.match(idle,/已收藏<span class="sr-only">「甲影片」/);assert.doesNotMatch(idle,/aria-busy|disabled=""/);
 const busy=render(createElement(ToggleButton,{...props,busy:true}));assert.match(busy,/aria-disabled="true"/);assert.match(busy,/aria-busy="true"/);assert.doesNotMatch(busy,/ disabled=""/);
 assert.match(render(createElement(ToggleButton,{...props,ready:false})),/ disabled=""/);
 assert.match(render(createElement(ToggleButton,{...props,error:'讀取失敗',onReload:noop})),/role="alert"[^>]*>讀取失敗<button type="button"[^>]*>重試/);
});
test('confirmations name the action, keep errors beside it and lock while sending',()=>{
 const props={title:'撤銷「腳本」？',confirmLabel:'確認撤銷',onConfirm:noop,onCancel:noop};
 const open=render(createElement(ConfirmPanel,props,'無法復原。'));const id=open.match(/aria-labelledby="([^"]+)"/)?.[1];assert.ok(id&&open.includes(`id="${id}"`));assert.match(open,/tabindex="-1"/);assert.match(open,/確認撤銷<\/button>[\s\S]*取消<\/button>/);
 const keep=render(createElement(ConfirmPanel,{...props,confirmLabel:'確認取消收藏',cancelLabel:'保留收藏'}));
 assert.match(keep,/確認取消收藏<\/button>.*保留收藏<\/button>/);
 const sending=render(createElement(ConfirmPanel,{...props,busy:true,error:'操作較頻繁，請稍候再試。'}));assert.equal((sending.match(/disabled=""/g)??[]).length,2);assert.match(sending,/處理中…/);assert.match(sending,/role="alert"[^>]*>操作較頻繁/);
});
test('undo is offered only when the removal can be reversed',()=>{
 const props={message:'已取消追蹤「甲頻道」。',busy:false,error:'',onClose:noop};
 assert.match(render(createElement(UndoNotice,{...props,onUndo:noop})),/復原<\/button>/);assert.doesNotMatch(render(createElement(UndoNotice,props)),/復原/);
});
test('a one-time value is read-only and never offers a reload that would lose it',()=>{
 const html=render(createElement(OneTimeSecret,{value:'fixture-value',title:'只顯示這一次',label:'新的 API 金鑰',closeLabel:'我已保存，關閉',onClose:noop}));
 assert.match(html,/readonly=""/i);assert.match(html,/value="fixture-value"/);assert.match(html,/複製<\/button>/);assert.doesNotMatch(html,/重新讀取|重試/);
});
test('phone controls are 44px with 16px field text; retry buttons never submit a form',()=>{
 const html=render(createElement(ErrorNotice,{message:'讀取失敗',onRetry:noop}));assert.match(html,/<button type="button" class="[^"]*min-h-11[^"]*sm:min-h-9/);
 assert.match(render(createElement(OneTimeSecret,{value:'x',title:'t',label:'l',closeLabel:'c',onClose:noop})),/<input[^>]*class="[^"]*text-base[^"]*sm:text-sm/);
});
test('keys with the same name and prefix are told apart by their record id',()=>{
 const key=(id:string)=>({id,prefix:'example',label:'合成資料',createdAt:'2026-10-11T10:00:00.000Z',lastUsedAt:null,revokedAt:null});
 // Ids are BIGINT strings; the last digits must survive.
 const [a,b]=['9007199254740993','9007199254740992'].map(id=>render(createElement(KeyLine,{k:key(id)})));
 assert.notEqual(a,b);assert.match(a!,/編號 9007199254740993/);assert.match(a!,/2026-10-11 18:00/);
 assert.equal(keyName(key('12')),'「合成資料」（編號 12）');
});
test('disabled controls turn grey instead of fading their label',()=>{
 for(const style of [button,primary,field,textButton]){assert.match(style,/disabled:opacity-100/);assert.match(style,/ disabled:text-zinc-600/);assert.match(style,/dark:disabled:text-zinc-400/);}
 assert.match(primary,/ disabled:bg-zinc-200/);assert.match(primary,/dark:disabled:bg-zinc-800/);
});
test('the analytics page offers to disable only while analytics may load',()=>{
 const view=(state:OptOutState,signal:string|null=null)=>render(createElement(OptOutView,{state,signal,onChoose:noop}));
 assert.match(view('in'),/目前未停用[\s\S]*在這裡為此瀏覽器停用[\s\S]*停用此瀏覽器的網站分析<\/button>/);
 for(const html of [view('out'),view('unavailable'),view('loading'),view('in','全球隱私控制（GPC）')])assert.doesNotMatch(html,/在這裡為此瀏覽器停用|停用此瀏覽器的網站分析/);
 assert.match(view('out'),/已停用[\s\S]*恢復網站分析<\/button>/);assert.match(view('out','全球隱私控制（GPC）'),/恢復後仍不會載入/);
 assert.match(view('unavailable'),/role="alert"[\s\S]*不需要另外停用/);assert.doesNotMatch(view('unavailable'),/<button/);
 assert.match(view('in','全球隱私控制（GPC）'),/不會載入[\s\S]*GPC/);
 assert.match(privacySignal({doNotTrack:'1'})!,/DNT/);assert.match(privacySignal({},'yes')!,/DNT/);assert.match(privacySignal({globalPrivacyControl:true})!,/GPC/);assert.equal(privacySignal({doNotTrack:'0',globalPrivacyControl:false}),null);
});
