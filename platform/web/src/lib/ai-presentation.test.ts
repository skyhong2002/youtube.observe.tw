import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement,type ReactElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {ImageConfigContext} from 'next/dist/shared/lib/image-config-context.shared-runtime';
import {imageConfigDefault} from 'next/dist/shared/lib/image-config';
import config from '../../next.config';
import {AiDailyBoard} from '../components/AiDailyBoard';
import type {AiDaysData,TopicRow} from '../../../api/src/contracts';
import {renderSettled} from './render-settled';

const topic:TopicRow={id:'t1',dailyId:5581,title:'颱風接近',channelCount:2,networkCount:2,videoCount:9,score:1,keywords:[],people:[],
 evidence:[{channelId:1,channelTitle:'甲台',event:'颱風路徑',videoIds:['AbCdEfGh123','AbCdEfGh124'],keywords:[],people:[],source:{table:'urt_channel_ai',id:1}}],
 unresolvedReferences:[],
 summary:{keywords:[{term:'颱風',count:3}],people:[],party:{green:7,blue:0},angle:{taiwan:0,china:0},camp:{dpp:0,kmt:0},
  videos:[{videoId:'AbCdEfGh123',channelId:1,
   channelAvatar:{url:'/media/channels/1/'+'a'.repeat(64)+'.png',revision:'a'.repeat(64),width:192,height:192,cachedAt:'2026-10-20T00:00:00.000Z'},
   channelTitle:'甲台',event:'颱風路徑'}]}};
const render=(element:ReactElement)=>renderToStaticMarkup(createElement(ImageConfigContext.Provider,{value:{...imageConfigDefault,...config.images}},element));
const settledRender=(element:ReactElement)=>renderSettled(createElement(ImageConfigContext.Provider,{value:{...imageConfigDefault,...config.images}},element));
const day=(rows:TopicRow[],extra:Partial<AiDaysData>={}):AiDaysData=>({date:'2026-10-20',dateFrom:null,dateTo:null,dailyId:5581,dataType:'oneday',condition:'all',rows,channels:2,source:'daily-cache',updatedAt:null,rawVideoRows:null,sourceChannels:2,...extra});

test('daily topics keep summary rows with a nonzero side, but load no YouTube player until asked', () => {
 const html=render(createElement(AiDailyBoard,{data:day([topic]),dated:true}));
 for(const label of ['關鍵字','人物','媒體陣營'])assert.match(html,new RegExp(`>${label}<`));
 // One main way to the evidence; the topic's other pages stay reachable beside it.
 assert.match(html,/\/ai\/events\/\d+\/wall[^>]*>核對全部來源影片.*本議題另有.*>議題分析<.*>跨日來源脈絡</s);
 // Angle and party views are 0 on both sides here, so those rows say nothing and are left out.
 for(const label of ['報導角度','政黨觀點'])assert.doesNotMatch(html,new RegExp(`>${label}<`));
 assert.match(html,/<figcaption[^>]*>.*src="\/media\/channels\/1\/a{64}\.png".*甲台.*<\/figcaption>/);
 assert.doesNotMatch(html,/<iframe/);
 assert.match(html,/aria-label="播放影片：甲台 - 颱風路徑"/);
 assert.match(html,/href="https:\/\/www\.youtube\.com\/watch\?v=AbCdEfGh123"/);
 // Within a shown row, a zero side stays printed but greyed.
 assert.match(html,/<span class="whitespace-nowrap text-zinc-600 dark:text-zinc-400">泛藍媒體 0 次<\/span>/);
 assert.match(html,/<span class="whitespace-nowrap">泛綠媒體 7 次<\/span>/);
});

test('the day counts stay available with their units; the stored record is only a tooltip', () => {
 const html=render(createElement(AiDailyBoard,{data:day([topic]),dated:true}));
 assert.match(html,/title="紀錄 #5581 · 資料類型 oneday"/);
 assert.doesNotMatch(html,/>[^<]*紀錄 #5581/);
 assert.match(html,/議題實際引用<\/dt><dd>1 個議題，.*共 9 次影片引用/);
 assert.doesNotMatch(html,/條件：/);
 // A missing raw count leaves its row out instead of showing a dash.
 assert.doesNotMatch(html,/收錄影片/);
 const withRaw=render(createElement(AiDailyBoard,{data:day([topic],{rawVideoRows:12}),dated:true}));
 assert.match(withRaw.replace(/<[^>]+>/g,''),/收錄影片名單內頻道當日共 12 支/);
});

test('an empty day names the day and condition and offers the previous day and all media', async () => {
 const html=await settledRender(createElement(AiDailyBoard,{data:day([],{condition:'green'}),dated:true}));
 assert.match(html,/2026-10-20 「泛綠」條件還沒有整理好的跨頻道議題/);
 assert.match(html,/href="\/ai\/days\/2026-10-19\/green"/);
 assert.match(html,/href="\/ai\/days\/2026-10-20"[^>]*>改看全部媒體/);
});

test('each linked channel opens the cited event, with snapshot or original fallback index, and people lead to profiles',()=>{
 const e=topic.evidence[0]!,runId='a'.repeat(64);
 const snapshot={...topic,id:'5581:0',summary:{...topic.summary!,people:[{term:'人物甲',count:2}]},
    evidence:[{...e,event:'天氣 & 交通',source:{...e.source,snapshotRunId:runId}}],
    unresolvedReferences:[{channelTitle:'未核對頻道',event:'未核對事件'}]};
 const regrouped={...topic,id:'derived-2026-10-20-green-0',grouping:'source-signals' as const,dailyId:0,
    evidence:[{...e,source:{...e.source,itemIndex:0}}]};
 const html=render(createElement(AiDailyBoard,{data:day([snapshot,regrouped],{condition:'green'}),dated:true}));
 const links=[...html.matchAll(/<a [^>]*href="(\/channels\/1\/ai\/days\?[^"]+)"[^>]*>(.*?)<\/a>/g)];
 assert.equal(links.length,2);
 for (const link of links) assert.match(link[2],/甲台.*看事件與 2 支影片/);
 const queries=links.map(m=>Object.fromEntries(new URL(m[1].replaceAll('&amp;','&'),'https://example.org').searchParams));
 assert.deepEqual(queries[0],{pk:'1',event:'天氣 & 交通',daily:'5581',snapshot:runId,topic:'5581:0',condition:'green'});
 assert.deepEqual(queries[1],{pk:'1',event:'颱風路徑',item:'0',topic:'derived-2026-10-20-green-0',condition:'green'});
 assert.ok(html.includes('href="/people/'+encodeURIComponent('人物甲')+'?date=2026-10-20"'));
 assert.match(html,/未核對頻道.*來源尚未核對，無法追溯影片/);
 assert.doesNotMatch(html,/href="\/channels\/1"/);
});

test('daily counts distinguish the source threshold from topic citations and preserve repeated references',()=>{
 const stats={channels:2,channelsWithEvents:1,eventRows:1,videoRefs:2};
 const html=render(createElement(AiDailyBoard,{data:day([{...topic,videoCount:3}],{sourceStats:stats}),dated:true}));
 const card=html.slice(html.indexOf('<article'),html.indexOf('<ul aria-label="各頻道事件"')).replace(/<[^>]+>/g,'');
 assert.match(card,/颱風接近本議題採用 2 個頻道、2 支影片（共 3 次影片引用）。/);
 assert.doesNotMatch(card,/媒體集團/);
 // One details block holds every count with its rules, between the source line and the topics.
 const counts=html.slice(html.indexOf('<details'),html.indexOf('</details>'));
 assert.ok(html.indexOf('</details>')<html.indexOf('<article'));
 assert.match(counts,/<summary[^>]*>讀到 2 \/ 2 個頻道的摘要/);
 const text=counts.replace(/<[^>]+>/g,'');
 assert.match(text,/讀取範圍已讀 2 個頻道的摘要.*達門檻事件1 個頻道、1 則事件，共 2 次影片引用.*議題實際引用1 個議題，共 3 次影片引用.*提示詞模擬按目前資料重選/);
 assert.match(text,/本議題採用 1 個頻道、2 支影片。讀取範圍/);
 // At most three short rules on the first layer, the rest behind their own disclosure.
 const [first,rest]=counts.split('<details>').slice(-2);
 assert.equal(first!.match(/<li>/g)?.length,3);
 assert.match(first!,/引用至少 2 支影片.*算 2 次、去重後 1 支.*引用數不能相加/);
 assert.match(rest!,/其他計數規則.*只列 1 支影片.*跨議題可能重複引用/);
 const regrouped=render(createElement(AiDailyBoard,{data:day([topic],{condition:'blue',source:'channel-summaries',sourceStats:stats}),dated:true}));
 assert.doesNotMatch(regrouped,/引用至少 2 支影片/);
 assert.match(regrouped,/事件有標題即可/);
});

test('the source line states its limits before any disclosure, and the prompt preview keeps its rule',()=>{
 const page=(extra:Partial<AiDaysData>)=>render(createElement(AiDailyBoard,{data:day([topic],extra),dated:true}));
 const source=(extra:Partial<AiDaysData>)=>page(extra).split('<details')[0]!;
 assert.match(source({}),/已存彙整.*當時的頻道名單.*AI 分組，未經人工查證/);
 assert.match(source({lineage:{state:'immutable-snapshot',runId:'abc'}}),/生成當時的摘要快照/);
 assert.match(source({lineage:{state:'snapshot-unavailable',runId:null}}),/來源快照無法讀取/);
 const regrouped={source:'channel-summaries',dailyId:null,condition:'blue'} as const;
 assert.match(source(regrouped),/重新分組.*沒有議題分析頁/);
 assert.doesNotMatch(source(regrouped),/已存彙整/);
 assert.match(page({}),/href="\/ai\/days\/2026-10-20\/prompt".*最新單日摘要.*至少 2 支影片/);
 assert.match(page(regrouped),/href="\/ai\/days\/2026-10-20\/blue\/prompt".*至少 1 支影片/);
});

test('missing summaries, unavailable video lists and invalid IDs stay visible outside the methodology',()=>{
 const evidence=[{...topic.evidence[0]!,videoIds:[],withheldVideoReferenceCount:9,invalidReferenceCount:1}];
 const html=render(createElement(AiDailyBoard,{data:day([{...topic,evidence,unresolvedReferences:[{channelTitle:'乙台',event:'防災'}]}],{sourceChannels:1}),dated:true}));
 assert.match(html.split('<details')[0]!,/1 個頻道的摘要未讀到/);
 const card=html.slice(html.indexOf('<article')).replace(/<[^>]+>/g,'');
 assert.match(card,/列出 2 個頻道，可追溯部分共 9 次影片引用.*無法去重.*1 個編號無效.*乙台.*來源尚未核對/);
 assert.doesNotMatch(card,/去重後 0 支/);
 assert.match(html,/未提供事件統計/);
});

test('a day of several topics counts a shared channel and video once in its one-sentence summary',()=>{
 const second={...topic,id:'t2',title:'第二議題',evidence:[{...topic.evidence[0]!,videoIds:['AbCdEfGh124','AbCdEfGh125']}]};
 const text=(rows:TopicRow[])=>render(createElement(AiDailyBoard,{data:day(rows),dated:true})).replace(/<[^>]+>/g,'');
 assert.match(text([topic,second]),/2 個議題共採用 1 個頻道、3 支影片。/);
 assert.match(text([{...topic,evidence:[{...topic.evidence[0]!,withheldVideoReferenceCount:3}]}]),/採用 1 個頻道，影片清單超過讀取上限，無法計算支數。/);
});
