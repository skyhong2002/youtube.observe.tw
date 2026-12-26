import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createElement,type ReactElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import SortTable,{type SortCards,type SortColumn} from '../app/admin/SortTable';
import {TagPicker} from '../app/admin/TagPicker';
import {Bookmarklet} from '../app/admin/ChannelTools';
import {accountMatches,roleChange,roleLabel,roleLock} from '../app/admin/users/access';
import {AccountCardHead,AccountCell} from '../app/admin/users/Users';
import {normalizeSourceId,sourceGuides,sourceProblem,type LinkedSource} from '../app/admin/editorial/command';
import {EditorialConsole} from '../app/admin/editorial/console';
import {GateNotice,ReviewTable,RuleNote,approvalEffect,styles} from '../app/admin/keywords/review-details';
import {RankingExclusionsView,exclusionsNote,restoredMessage} from '../app/admin/keywords/ranking-exclusions';
import IngestionConsole,{OutcomeView} from '../app/ops/ingestion/console';
import {OpsError,opsMessage,parseOptions,queueState} from '../app/ops/ingestion/messages';

const render=(element:ReactElement)=>renderToStaticMarkup(element);
const noop=()=>{};
type Row={id:number;name:string};
const columns:SortColumn<Row>[]=[{key:'name',label:'名稱',sort:r=>r.name,cell:r=>r.name}];
const sorted=(rows:Row[],onClear?:()=>void)=>render(createElement(SortTable<Row>,{rows,columns,rowKey:r=>r.id,label:'測試表',initial:{key:'name',dir:'asc'},empty:'沒有符合條件的資料。',onClear}));
test('an empty table explains itself outside the sideways scroller and can clear its filters',()=>{
 const html=sorted([],noop),scroller=html.slice(html.indexOf('<section'),html.indexOf('</section>'));
 assert.doesNotMatch(scroller,/沒有符合條件/);assert.match(html,/沒有符合條件的資料。<\/p><button type="button"[^>]*>清除條件/);assert.match(scroller,/<th /);
 assert.doesNotMatch(sorted([]),/清除條件/);assert.doesNotMatch(sorted([{id:1,name:'甲'}],noop),/清除條件|沒有符合/);
});
test('tag picker lists chosen names even when search could hide them, and long names can wrap',()=>{
 const long='字'.repeat(32),html=render(createElement(TagPicker,{tags:[{id:1,name:long},{id:2,name:'新聞'}],selected:new Set([1]),onToggle:noop,label:'分類'}));
 assert.ok(html.includes(`已選 1 個：${long}`));assert.match(html,/class="[^"]*max-w-full whitespace-normal!/);
 assert.doesNotMatch(render(createElement(TagPicker,{tags:[{id:2,name:'新聞'}],selected:new Set<number>(),onToggle:noop,label:'分類'})),/已選/);
});
test('phones fold the bookmark instructions but keep copying in view',()=>{
 const html=render(createElement(Bookmarklet)),tag=(text:string)=>html.match(new RegExp(`<(?:p|a|button)\\b[^>]*>${text}`))![0];
 const guide=html.match(/<button[^>]*aria-expanded="false"[^>]*aria-controls="([^"]+)"[^>]*>查看安裝說明/)!;
 assert.match(guide[0],/ sm:hidden"/);assert.ok(tag('在電腦上').includes(`id="${guide[1]}"`));
 for(const text of ['在電腦上','管理這個 YouTube'])assert.match(tag(text),/max-sm:hidden/,text);
 assert.doesNotMatch(tag('複製書籤網址'),/hidden/);
});
test('role changes name the account and spell out the effect in both directions',()=>{
 const reader={name:'讀者甲',email:'reader@example.test',role:'reader' as const},admin={name:null,email:'admin@example.test',role:'admin' as const};
 const grant=roleChange(reader);assert.equal(grant.role,'admin');assert.match(grant.title,/讀者甲（reader@example\.test） 設為管理員/);assert.match(grant.effect,/調整其他帳號/);
 const revoke=roleChange(admin);assert.equal(revoke.role,'reader');assert.match(revoke.title,/admin@example\.test 設為讀者/);assert.match(revoke.effect,/不能再使用管理後台/);
 assert.equal(roleLabel({disabled:true,role:'admin',adminSource:'config'}),'帳號停用');assert.equal(roleLabel({disabled:false,role:'admin',adminSource:'config'}),'管理員＊');assert.equal(roleLabel({disabled:false,role:'admin',adminSource:'granted'}),'管理員');assert.equal(roleLabel({disabled:false,role:'reader',adminSource:null}),'讀者');
 for(const q of ['','甲','READER@'])assert.ok(accountMatches(reader,q),q);assert.ok(!accountMatches(reader,'admin'));assert.ok(accountMatches(admin,'admin'));
});
test('keyword review states offer the next step on phones and desktops',()=>{
 assert.match(render(createElement(GateNotice,{state:{kind:'forbidden'}})),/role="alert"[\s\S]*href="\/my"/);
 const filtered=render(createElement(ReviewTable,{rows:[],selectedId:null,version:'v2026_12',onClear:noop}));assert.match(filtered,/「v2026_12」沒有覆核紀錄[\s\S]*清除篩選/);
 assert.doesNotMatch(render(createElement(ReviewTable,{rows:[],selectedId:null})),/清除篩選/);
 assert.match(styles.field,/text-base/);assert.match(styles.button,/min-h-11/);
 const rows=[{termKey:'a'.repeat(64),term:'測試詞',reviewId:'r',vocabularyVersion:'v1',decidedBy:'user:1',decidedAt:'2026-12-01T00:00:00.000Z',reason:'泛用詞'}];
 assert.match(render(createElement(RankingExclusionsView,{rows,busy:null,onRestore:noop})),/恢復顯示<span class="sr-only">「測試詞」/);
});
test('ops options must be one JSON object and say how to fix them',()=>{
 assert.deepEqual(parseOptions('{"limit":25}'),{ok:true,value:{limit:25}});assert.deepEqual(parseOptions('{}'),{ok:true,value:{}});
 for(const bad of ['','{','{limit:25}','{"a":1,}']){const r=parseOptions(bad);assert.ok(!r.ok&&/有效的 JSON/.test(r.message),bad);}
 for(const bad of ['[]','null','1','"x"']){const r=parseOptions(bad);assert.ok(!r.ok&&/JSON 物件/.test(r.message),bad);}
});
test('ops errors are plain Chinese, never raw text, and an unanswered enqueue is not called a failure',()=>{
 assert.match(opsMessage(new OpsError('UNAUTHORIZED',401)),/憑證不正確/);assert.match(opsMessage(new OpsError('EXECUTION_GATED',403),true),/沒有加入佇列/);
 const raw=opsMessage(new OpsError('SELECT secret FROM t',400));assert.doesNotMatch(raw,/SELECT|secret/);assert.match(raw,/HTTP 400/);assert.doesNotMatch(opsMessage(new OpsError('constructor',400)),/function|constructor/);
 for(const lost of [new DOMException('The operation timed out.','TimeoutError'),new SyntaxError('Unexpected token <'),new OpsError('',502)]){const message=opsMessage(lost,true);assert.match(message,/無法確認是否已加入佇列/);assert.match(message,/相同執行編號/);}
 assert.doesNotMatch(opsMessage(new SyntaxError('Unexpected token <')),/Unexpected|佇列/);
 assert.equal(queueState('waiting'),'等待執行');assert.equal(queueState(undefined),'狀態不明');assert.equal(queueState('new-state'),'new-state');
});
test('the ops console starts locked, masks the credential and explains what is missing',()=>{
 const html=render(createElement(IngestionConsole));
 assert.match(html,/type="password"/);assert.match(html,/請先輸入管理憑證並載入工作清單/);
 for(const label of ['檢查參數','加入背景佇列','載入工作清單','讀取工作紀錄'])assert.match(html,new RegExp(`<button type="(?:button|submit)"[^>]* disabled=""[^>]*>${label}`),label);
 assert.match(render(createElement(OutcomeView,{outcome:{step:'run',failed:true,text:'參數已變更，請重新檢查。'}})),/role="alert"/);
 assert.match(render(createElement(OutcomeView,{outcome:{step:'run',failed:false,text:'參數檢查通過',detail:{note:'<b>x</b>'}}})),/role="status"[\s\S]*&lt;b&gt;x/);
});

test('phones get cards with every field, the order in words and a way to the full table',()=>{
 type Wide={id:number;name:string;a:number;b:number;c:number};
 const wide:SortColumn<Wide>[]=[{key:'name',label:'名稱',sort:r=>r.name,cell:r=>r.name},{key:'a',label:'主要',num:true,sort:r=>r.a,cell:r=>'a'+r.a},{key:'b',label:'細項一',num:true,detail:true,sort:r=>r.b,cell:r=>'b'+r.b},{key:'c',label:'細項二',num:true,detail:true,sort:r=>r.c,cell:r=>'c'+r.c}];
 const cards:SortCards<Wide>={head:r=>'完整 '+r.name,name:r=>r.name,main:['a'],actions:r=>'動作 '+r.name};
 const view=(key:string)=>render(createElement(SortTable<Wide>,{rows:[{id:1,name:'甲',a:1,b:2,c:3},{id:2,name:'乙',a:4,b:5,c:6}],columns:wide,rowKey:r=>r.id,label:'測試表',initial:{key,dir:'desc'},cards}));
 const html=view('a'),list=html.slice(html.indexOf('<ul'),html.indexOf('</ul>')),tableHtml=html.slice(html.indexOf('<table'));
 assert.ok(list.indexOf('完整 乙')<list.indexOf('完整 甲'),'cards follow the same order as the table');
 for(const text of ['動作 乙','其他資料','細項一','b5','c6'])assert.ok(list.includes(text),text);
 for(const label of ['名稱','主要','細項一','細項二'])assert.match(html,new RegExp('<option[^>]*>'+label));
 assert.match(html,/改為少到多/);assert.match(html,/改看完整表格/);assert.match(html,/顯示全部欄位（還有 2 欄）/);
 // The desktop table keeps to its main columns, plus the one it is ordered by.
 assert.doesNotMatch(tableHtml,/細項/);const byDetail=view('b');assert.match(byDetail.slice(byDetail.indexOf('<table')),/細項一/);
 const detailCard=byDetail.slice(byDetail.indexOf('<ul'),byDetail.indexOf('<details'));assert.match(detailCard,/b5/);
});
test('accounts never cut the email on a card or on a desktop, and say why a role is locked',()=>{
 const email='a.very.long.address.that.does.not.fit@example.test',row={name:'讀者甲',email,picture:null,createdAt:'2026-12-01T00:00:00.000Z'};
 const card=render(createElement(AccountCardHead,{row}));assert.ok(card.includes(email));assert.doesNotMatch(card,/truncate|line-clamp|hidden max|max-sm:hidden/);
 assert.doesNotMatch(render(createElement(AccountCell,{row})),/sm:truncate/);
 const user={id:2,disabled:false,adminSource:null};
 assert.equal(roleLock(user,1),null);assert.match(roleLock(user,2)!.reason,/不能變更自己的身分/);
 assert.match(roleLock({...user,adminSource:'config'},1)!.reason,/由伺服器設定/);assert.doesNotMatch(roleLock({...user,adminSource:'config'},2)!.reason,/其他管理員/);
 assert.match(roleLock({...user,disabled:true},1)!.reason,/停用/);
});
test('keyword review puts the general rule second and says what each decision does here',()=>{
 assert.match(render(createElement(RuleNote)),/^<details class/);assert.match(render(createElement(RuleNote,{open:true})),/^<details[^>]* open=""/);
 assert.match(approvalEffect('youtube-ranking-display',true),/會套用到熱門標籤排行/);assert.match(approvalEffect('youtube-ranking-display',false),/不會改變/);
 for(const applied of [true,false])assert.match(approvalEffect('youtube-text-matching',applied),/只留下紀錄/);
 assert.match(restoredMessage('甲',true),/可以重新列入/);assert.match(restoredMessage('甲',undefined),/無法確認/);assert.match(restoredMessage('甲',false),/不會因此改變/);for(const applied of [undefined,false])assert.doesNotMatch(restoredMessage('甲',applied),/重新列入/);
});
test('editorial source numbers: examples are valid, addresses are read only when they are unambiguous',()=>{
 for(const [kind,guide] of Object.entries(sourceGuides)){assert.match(guide.example,guide.pattern,kind);assert.equal(sourceProblem('create',kind,guide.example,[],null),'',kind);}
 for(const url of ['https://www.youtube.com/watch?v=aB-_efghijk&t=5','https://youtu.be/aB-_efghijk',' aB-_efghijk '])assert.equal(normalizeSourceId('video',url),'aB-_efghijk',url);
 assert.equal(normalizeSourceId('event','https://youtube.observe.tw/ai/events/456'),'456');
 // With ?event= the number may belong to a daily analysis, so it is not guessed.
 for(const url of ['https://youtube.observe.tw/ai/events/456?event=x','https://outside.test/ai/events/456'])assert.notEqual(sourceProblem('create','event',url,[],null),'',url);
 for(const [kind,bad] of [['video','short'],['daily','123'],['daily','0:1'],['event','0'],['story','x'],['article','12a']] as const)assert.notEqual(sourceProblem('create',kind,bad,[],null),'',bad);
 assert.equal(sourceProblem('create','video','  ',[],null),'');
});
test('editorial compares a source with the draft and with what the event already cites',()=>{
 const linked:LinkedSource[]=[{id:'s1',headline:'影片甲',kind:'video',source_id:'abcdefghijk'}],id='abcdefghijk';
 assert.match(sourceProblem('create','video',id,[{kind:'video',sourceId:id}],null),/已經在下方清單/);
 assert.match(sourceProblem('attach','video',id,[],linked),/更新已引用來源快照/);assert.equal(sourceProblem('refresh','video',id,[],linked),'');
 assert.match(sourceProblem('refresh','video','ABCDEFGHIJK',[],linked),/沒有引用這個來源/);assert.equal(sourceProblem('attach','video','ABCDEFGHIJK',[],linked),'');
 // Sources that could not be read are unknown, not absent.
 for(const action of ['attach','refresh'] as const)assert.equal(sourceProblem(action,'video',id,[],null),'');
 const html=render(createElement(EditorialConsole,{access:{mode:'service',token:'fixture'}}));
 assert.match(html,/placeholder="例如 abcdefghijk"/);assert.match(html,/watch\?v= 後面的 11 個字元/);assert.match(html,/「建立事件」不需要先載入清單/);
 // The action decides whether the list is needed, so it is asked first.
 const order=['審核動作','不需要先載入清單','>載入事件與候選<','事件名稱'].map(text=>html.indexOf(text));assert.ok(order.every((at,i)=>at>(order[i-1]??-1)),String(order));
});
test('the exclusion list promises only what the review status has confirmed',()=>{
 const unknown=exclusionsNote({checking:false});assert.match(unknown,/無法讀取目前狀態/);assert.match(unknown,/不能確認你現在能否恢復顯示/);
 for(const note of [unknown,exclusionsNote({checking:true}),exclusionsNote({checking:false,writeEnabled:false,rankingApplied:true}),exclusionsNote({checking:false,writeEnabled:true,rankingApplied:false})])assert.doesNotMatch(note,/重新列入/);
 assert.match(exclusionsNote({checking:false,writeEnabled:false,rankingApplied:true}),/只能查看/);
 assert.match(exclusionsNote({checking:false,writeEnabled:true,rankingApplied:false}),/排行不會改變/);
 assert.match(exclusionsNote({checking:false,writeEnabled:true,rankingApplied:true}),/可以重新列入熱門標籤排行/);
 assert.doesNotMatch(render(createElement(RankingExclusionsView,{rows:[],busy:null,onRestore:noop,canExclude:false})),/按「排除」/);
});

import {WorkflowOptions} from '../app/ops/ingestion/WorkflowOptions';
test('statistics use optional fields while advanced values remain editable without loss',()=>{
 const form=(job:string,options:string)=>render(createElement(WorkflowOptions,{job,options,parsed:parseOptions(options),disabled:false,description:'hint',onChange:()=>{}}));
 const stats=form('youtube.videos.stats','{"limit":25,"videoId":"001"}');
 assert.match(stats,/處理筆數上限.*value="25".*指定影片 ID.*value="001"/s);
 assert.doesNotMatch(stats,/<textarea/);
 assert.match(form('youtube.channels.stats','{}'),/指定頻道編號.*更新間隔/s);
 for(const raw of ['{"today":true}','{"limit":null}','{']){
  const html=form('youtube.videos.stats',raw);
  assert.match(html,/<textarea/);assert.match(html,/disabled=""[^>]*>切換為欄位/);
 }
 assert.match(form('example','{}'),/<textarea/);
 assert.doesNotMatch(form('toString','{}'),/影片統計參數/);
});
