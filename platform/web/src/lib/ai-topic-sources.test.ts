import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire,registerHooks} from 'node:module';
import {createElement,type ReactElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {ImageConfigContext} from 'next/dist/shared/lib/image-config-context.shared-runtime';
import {imageConfigDefault} from 'next/dist/shared/lib/image-config';
import config from '../../next.config';
import {AiDailyBoard} from '../components/AiDailyBoard';
import {EventSources} from '../components/ai/EventSources';
import {channelCoverage,channelsNotCited,citationTally,sourceVideos,topicTally} from './ai-topic-sources';
import type {AiDaysData,AiEventWallVideo,EventEvidence,TopicRow} from '../../../api/src/contracts';

const A='AbCdEfGh001',B='AbCdEfGh002',C='AbCdEfGh003';
const event=(channelId:number,name:string,videoIds:string[],extra:Partial<EventEvidence>={}):EventEvidence=>({channelId,channelTitle:name,event:`${name}的事件`,videoIds,keywords:[],people:[],source:{table:'urt_channel_ai',id:channelId},...extra});
const topic=(n:number,evidence:EventEvidence[],extra:Partial<TopicRow>={}):TopicRow=>({id:`9:${n}`,dailyId:9,title:`議題${n+1}`,channelCount:evidence.length,networkCount:evidence.length,videoCount:evidence.reduce((sum,e)=>sum+e.videoIds.length,0),score:1,keywords:[],people:[],evidence,unresolvedReferences:[],...extra});
const render=(element:ReactElement)=>renderToStaticMarkup(createElement(ImageConfigContext.Provider,{value:{...imageConfigDefault,...config.images}},element));
const day=(rows:TopicRow[]):AiDaysData=>({date:'2026-10-20',dateFrom:null,dateTo:null,dailyId:9,dataType:'oneday',condition:'all',rows,channels:3,source:'daily-cache',updatedAt:null,rawVideoRows:null,sourceChannels:3});
const board=(rows:TopicRow[])=>render(createElement(AiDailyBoard,{data:day(rows),dated:true}));
const video=(id:string,channelId:number,title:string)=>({id,channelId,title,publishedAt:null});

test('citations, distinct videos and invalid references are counted apart; withheld lists give no distinct count',()=>{
 assert.deepEqual(citationTally([event(1,'甲',[A,B]),event(2,'乙',[B,'bad'])]),{references:4,distinct:2,invalid:1});
 assert.deepEqual(citationTally([event(1,'甲',[],{withheldVideoReferenceCount:7})]),{references:7,distinct:null,invalid:0});
 // A regrouped topic already stores distinct videos in videoCount; its citations come from the events.
 const evidence=[event(1,'甲',[A,B]),event(2,'乙',[B])];
 assert.deepEqual(topicTally({evidence,videoCount:2,grouping:'source-signals'}),{references:3,distinct:2,invalid:0});
 assert.match(board([topic(0,evidence)]),/採用 .*2 個頻道.*2 支影片.*共 3 次影片引用/);
});

const single=[topic(0,[event(1,'甲',[A])])],rule=(extra:Partial<AiDaysData>)=>render(createElement(AiDailyBoard,{data:{...day(single),sourceStats:{channels:1,channelsWithEvents:0,eventRows:0,videoRefs:0},...extra},dated:true}));
test('the threshold is explained as a counting rule only where topics may cite events below it',()=>{
 assert.match(rule({}),/門檻只用於這項統計和提示詞選材，議題仍可引用未達門檻的事件/);
 const snapshot=rule({lineage:{state:'immutable-snapshot',runId:'r'}});
 assert.match(snapshot,/只採用引用至少 2 支影片的事件/);assert.doesNotMatch(snapshot,/仍可引用未達門檻|也可引用只列 1 支/);
 assert.doesNotMatch(rule({condition:'blue'}),/2 支影片的門檻|只採用引用至少/);
});

test('the channel comparison follows channel IDs and never calls an unresolved name absent',()=>{
 const topics=[topic(0,[event(1,'甲',[A]),event(1,'甲',[B]),event(2,'乙',[C])]),topic(1,[event(1,'甲',[A])],{unresolvedReferences:[{channelTitle:'乙',event:'x'}]}),topic(2,[event(3,'乙',[A])])];
 const coverage=channelCoverage(topics);
 assert.deepEqual(coverage.map(c=>[c.channelId,c.topics.map(t=>[t.index,t.references])]),[[1,[[0,2],[1,1]]],[2,[[0,1]]],[3,[[2,1]]]]);
 assert.deepEqual(channelsNotCited(topics[1]!,coverage),[]);
 assert.deepEqual(channelsNotCited(topics[2]!,coverage).map(c=>c.channelId),[1,2]);
});

test('several topics lead with an index whose links all land on a topic; one topic needs none',()=>{
 const rows=Array.from({length:7},(_,i)=>topic(i,[event(1,'甲',[A]),...(i?[]:[event(2,'乙',[B])])])),html=board(rows);
 const index=html.slice(html.indexOf('aria-label="議題目錄"'),html.indexOf('<article'));
 assert.ok(index.length>0&&html.indexOf('aria-label="議題目錄"')<html.indexOf('<article'));
 assert.match(index,/展開其餘 2 個議題/);
 for(const [,id] of index.matchAll(/href="#(topic-[^"]+)"/g))assert.ok(html.includes(`<article class="`)&&html.includes(`id="${id}"`),id);
 for(const row of rows)assert.ok(index.split('哪家報導了哪些議題')[0]!.includes(`href="#topic-${row.id}"`));
 assert.match(index,/aria-label="議題 1：議題1，1 次影片引用"/);
 assert.match(index,/不代表該頻道沒有報導/);
 assert.match(html,/其他議題有引用、這裡沒列的 1 個頻道<\/summary><p[^>]*>乙<\/p>/);
 assert.doesNotMatch(board([rows[0]!]),/議題目錄|這裡沒列/);
});

test('stored topics link to their source wall and history; regrouped topics get no invented pages',()=>{
 const stored=board([topic(0,[event(1,'甲',[A])],{title:'交通 & 建設'})]),query='event='+encodeURIComponent('交通 & 建設').replaceAll('%20','+');
 for(const href of [`/ai/events/9/wall?${query}`,`/ai/days/9/events?${query}`,`/ai/days/9/events/history?${query}`])assert.ok(stored.includes(`href="${href}"`),href);
 assert.doesNotMatch(board([topic(0,[event(1,'甲',[A])],{grouping:'source-signals',dailyId:0})]),/\/ai\/events\/|\/ai\/days\/0/);
});

test('a cited video gets a title and link only when stored under the citing channel',()=>{
 const evidence=[event(1,'甲',[A,B,'bad']),event(2,'乙',[A])];
 const rows=sourceVideos(evidence,[video(A,1,'甲的影片'),video(B,2,'別台影片')]);
 assert.deepEqual(rows.map(r=>r.map(v=>[v.state,v.title,v.repeated])),[[['verified','甲的影片',true],['unmatched',null,false],['invalid',null,false]],[['unmatched',null,true]]]);
 const html=render(createElement(EventSources,{data:{dailyId:9,topics:[topic(0,evidence,{unresolvedReferences:[{channelTitle:'丙',event:'丙事件'}]})],videos:[video(A,1,'甲的影片'),video(B,2,'別台影片')] as never},wallHref:'/ai/events/9/wall?event=x'}));
 assert.match(html,/2 個頻道 · 2 則事件 · .*4 次影片引用.*去重後 2 支.*1 個編號無效.*未經人工查證/);
 assert.match(html,new RegExp(`href="/videos/${A}"[^>]*>甲的影片`));
 assert.doesNotMatch(html,new RegExp(`href="/videos/${B}"|別台影片`));
 assert.match(html,/未核對到同頻道影片.*影片編號格式無效/s);
 assert.match(html,/href="\/channels\/1\/ai\/days\?pk=1&amp;event=[^"]*topic=9%3A0"/);
 assert.match(html,/1 則來源尚未核對，無法追溯影片.*丙 · 丙事件/);
});

test('an event without a stored grouping says so, and long lists stay reachable',()=>{
 const empty=render(createElement(EventSources,{data:{dailyId:9,topics:[],videos:[]},wallHref:'/ai/events/9/wall'}));
 assert.match(empty,/沒有可對應的每日分組.*href="\/ai\/events\/9\/wall"/);
 const many=render(createElement(EventSources,{data:{dailyId:9,topics:[topic(0,Array.from({length:8},(_,i)=>event(i+1,`頻道${i+1}`,i?[A]:[A,B,C,'AbCdEfGh004'])))],videos:[]}}));
 assert.match(many,/其餘 2 則頻道事件.*頻道8/);assert.match(many,/其餘 1 支影片.*AbCdEfGh004/);
});

test('the event page puts its sources before the missing analysis, and the wall counts each video once',async t=>{
 const hook=registerHooks({resolve(specifier,context,next){return next(specifier,specifier==='server-only'?{...context,conditions:[...context.conditions,'react-server']}:context);}});
 const require=createRequire(import.meta.url);
 const {AiEventBoard}:typeof import('../components/ai/AiEventBoard')=require('../components/ai/AiEventBoard');
 const {AiEventWallBoard}:typeof import('../components/ai/AiEventWallBoard')=require('../components/ai/AiEventWallBoard');
 hook.deregister();
 const meta={schemaVersion:1,requestedAt:'2026-10-20T05:00:00Z',updatedAt:null,timezone:'Asia/Taipei',source:'mariadb',dataset:'live',coverage:{},warnings:[]};
 const resolution={requestedTitle:'議題1',canonicalTitle:'議題1',kind:'exact',sourceDailyId:9,topicIds:['9:0']};
 const topics=[topic(0,[event(1,'甲',[A])])],card=(videoId:string,channelId:number,media:string,extra:Partial<AiEventWallVideo>={}):AiEventWallVideo=>({videoId,label:media,media,kind:'source',title:null,source:{channelId,channelTitle:media,channelAvatar:null},...extra});
 const link=(channelId:number,channelTitle:string,name:string)=>({channelId,channelTitle,event:name,topicId:'9:0',source:{table:'urt_channel_ai' as const,id:channelId}});
 let cited:AiEventWallVideo[]=[];
 t.mock.method(globalThis,'fetch',async(input:string|URL|Request)=>{
  const url=String(input instanceof Request?input.url:input);
  if(url.includes('/history')||url.includes('/related'))return Response.json({},{status:404});
  if(url.includes('/wall'))return Response.json({meta,data:{event:'議題1',date:'2026-10-20',dailyId:9,resolution,evidenceCoverage:{},citedVideos:cited,sourceVideos:[card(A,1,'甲',{channelEvents:[link(1,'甲','甲事件')]}),card(B,1,'甲',{channelEvents:[link(1,'甲','甲事件'),link(2,'乙','乙事件'),link(2,'乙','乙另一事件')]}),card(C,2,'乙')],sourceVideosTotal:3}});
  return Response.json({meta,data:{id:9,dailyId:9,title:'議題1',date:'2026-10-20',topic:topics[0],topics,idKind:'daily',analyses:[],videos:[video(A,1,'甲的影片')],resolution,presentation:{summaries:[],people:null,media:null},evidenceCoverage:{}}});
 });
 // The related-videos section is its own async server component; this synchronous renderer cannot
 // resolve it, so only the element tree before it is drawn.
 const drop=(node:unknown):unknown=>Array.isArray(node)?node.map(drop):node&&typeof node==='object'&&'props' in node&&(node as ReactElement).type&&typeof (node as ReactElement).type==='function'&&((node as ReactElement).type as {name:string}).name==='TopicRelatedVideos'?null:node;
 const tree=await AiEventBoard({apiPath:'ai/days/9/events',title:'事件',path:'/ai/days/9/events',search:{event:'議題1'}}) as ReactElement<{children:React.ReactNode}>;
 const page=render(createElement('main',null,...(drop(tree.props.children) as React.ReactNode[])));
 assert.match(page,/報導頻道與來源影片.*甲的影片.*尚無獨立的 AI 事件分析.*回到 2026-10-20 每日議題/s);
 const wall=render(await AiEventWallBoard({apiPath:'ai/events/9/wall',path:'/ai/events/9/wall',search:{event:'議題1'}}) as ReactElement);
 assert.match(wall,/本頁列出 3 支影片，每支只列一次.*甲 2 支、乙 1 支/);
 assert.match(wall,/目前沒有獨立事件分析引用的影片.*每日彙整與其他來源影片（3 支）/s);
 const [first,second,third]=wall.split('<article').slice(1).map(c=>c.split('</article>')[0]!),plain=(html:string)=>html.replace(/<[^>]+>/g,'');
 assert.match(plain(first!),/所屬頻道事件甲 · 甲事件，查看頻道事件$/);
 assert.match(first!,/href="\/channels\/1\/ai\/days\?pk=1&amp;event=[^"]*topic=9%3A0"/);
 assert.match(plain(second!),/所屬頻道事件 3 則甲 · 甲事件.*其餘 2 則事件乙 · 乙事件.*乙 · 乙另一事件/);
 assert.match(plain(third!),/未提供所屬事件/);
 assert.doesNotMatch(wall,/彙整或分析來源/);
 cited=[card(A,1,'甲',{kind:'fact',label:'事實',title:'新標題',analysisTitle:'舊標題'}),card(B,1,'甲',{kind:'fact',label:'事實',title:'同標題',analysisTitle:'同標題'}),card(C,2,'乙',{kind:'fact',label:'事實',title:'無紀錄'}),card('AbCdEfGh004',2,'乙',{kind:'fact',label:'事實',title:'影片標題待補',analysisTitle:'舊標題'})];
 const [changed,same,unknown,untitled]=render(await AiEventWallBoard({apiPath:'ai/events/9/wall',path:'/ai/events/9/wall',search:{event:'議題1'}}) as ReactElement).split('<article').slice(1).map(c=>plain(c.split('</article>')[0]!));
 assert.match(changed!,/影片標題：新標題標題已變更 · AI 分析當時：舊標題/);
 assert.match(same!,/與 AI 分析當時的標題相同/);assert.doesNotMatch(same!,/已變更/);
 assert.doesNotMatch(unknown!,/分析當時/);
 assert.match(untitled!,/AI 分析當時標題：舊標題/);assert.doesNotMatch(untitled!,/已變更/);
});
