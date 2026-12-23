import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement,type ReactElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {ImageConfigContext} from 'next/dist/shared/lib/image-config-context.shared-runtime';
import {imageConfigDefault} from 'next/dist/shared/lib/image-config';
import config from '../../next.config';
import {AiDailyBoard} from '../components/AiDailyBoard';
import type {AiDaysData,TopicRow} from '../../../api/src/contracts';

const topic:TopicRow={id:'t1',dailyId:5581,title:'颱風接近',channelCount:2,networkCount:2,videoCount:9,score:1,keywords:[],people:[],
 evidence:[{channelId:1,channelTitle:'甲台',event:'颱風路徑',videoIds:['AbCdEfGh123','AbCdEfGh124'],keywords:[],people:[],source:{table:'urt_channel_ai',id:1}}],
 unresolvedReferences:[],
 summary:{keywords:[{term:'颱風',count:3}],people:[],party:{green:7,blue:0},angle:{taiwan:0,china:0},camp:{dpp:0,kmt:0},
  videos:[{videoId:'AbCdEfGh123',channelId:1,
   channelAvatar:{url:'/media/channels/1/'+'a'.repeat(64)+'.png',revision:'a'.repeat(64),width:192,height:192,cachedAt:'2026-10-20T00:00:00.000Z'},
   channelTitle:'甲台',event:'颱風路徑'}]}};
const render=(element:ReactElement)=>renderToStaticMarkup(createElement(ImageConfigContext.Provider,{value:{...imageConfigDefault,...config.images}},element));
const day=(rows:TopicRow[],extra:Partial<AiDaysData>={}):AiDaysData=>({date:'2026-10-20',dateFrom:null,dateTo:null,dailyId:5581,dataType:'oneday',condition:'all',rows,channels:2,source:'daily-cache',updatedAt:null,rawVideoRows:null,sourceChannels:2,...extra});

test('daily topics keep summary rows with a nonzero side, but load no YouTube player until asked', () => {
 const html=render(createElement(AiDailyBoard,{data:day([topic]),dated:true}));
 for(const label of ['媒體數','關鍵字','人物','媒體陣營'])assert.match(html,new RegExp(`>${label}<`));
 // Angle and party views are 0 on both sides here, so those rows say nothing and are left out.
 for(const label of ['報導角度','政黨觀點'])assert.doesNotMatch(html,new RegExp(`>${label}<`));
 assert.match(html,/<figcaption[^>]*>.*src="\/media\/channels\/1\/a{64}\.png".*甲台.*<\/figcaption>/);
 assert.doesNotMatch(html,/<iframe/);
 assert.match(html,/aria-label="播放影片：甲台 - 颱風路徑"/);
 assert.match(html,/href="https:\/\/www\.youtube\.com\/watch\?v=AbCdEfGh123"/);
 // Within a shown row, a zero side stays printed but greyed.
 assert.match(html,/<span class="whitespace-nowrap text-zinc-600 dark:text-zinc-400">泛藍媒體 0 則<\/span>/);
 assert.match(html,/<span class="whitespace-nowrap">泛綠媒體 7 則<\/span>/);
});

test('the day summary reads channels → cited videos → topics; the stored record is only a tooltip', () => {
 const html=render(createElement(AiDailyBoard,{data:day([topic]),dated:true}));
 assert.match(html,/title="紀錄 #5581 · 資料類型 oneday"/);
 assert.doesNotMatch(html,/>[^<]*紀錄 #5581/);
 assert.match(html,/跨頻道議題<\/div><div[^>]*>1<span[^>]*>個<\/span>/);
 assert.doesNotMatch(html,/條件：/);
 // A missing raw count leaves its card out instead of showing a dash.
 assert.doesNotMatch(html,/當日收錄影片/);
 const withRaw=render(createElement(AiDailyBoard,{data:day([topic],{rawVideoRows:12}),dated:true}));
 assert.match(withRaw,/當日收錄影片<\/div><div[^>]*>12<span[^>]*>支<\/span>/);
});

test('an empty day names the day and condition and offers the previous day and all media', () => {
 const html=render(createElement(AiDailyBoard,{data:day([],{condition:'green'}),dated:true}));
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
 for (const link of links) assert.match(link[2],/甲台.*看事件.*查看頻道事件/);
 const queries=links.map(m=>Object.fromEntries(new URL(m[1].replaceAll('&amp;','&'),'https://example.org').searchParams));
 assert.deepEqual(queries[0],{pk:'1',event:'天氣 & 交通',daily:'5581',snapshot:runId,topic:'5581:0',condition:'green'});
 assert.deepEqual(queries[1],{pk:'1',event:'颱風路徑',item:'0',topic:'derived-2026-10-20-green-0',condition:'green'});
 assert.ok(html.includes('href="/people/'+encodeURIComponent('人物甲')+'?date=2026-10-20"'));
 assert.match(html,/未核對頻道.*來源尚未核對/);
 assert.doesNotMatch(html,/href="\/channels\/1"/);
});

test('daily counts distinguish the source threshold from topic citations and preserve repeated references',()=>{
 const stats={channels:2,channelsWithEvents:1,eventRows:1,videoRefs:2};
 const html=render(createElement(AiDailyBoard,{data:day([{...topic,videoCount:3}],{sourceStats:stats}),dated:true}));
 assert.match(html,/共讀取 2 個頻道的摘要/);
 const visible=html.split('<details')[0]!;
 assert.match(visible,/達門檻頻道／已讀頻道.*1 \/ 2.*有標題且引用至少 2 支影片/s);
 assert.match(visible,/達門檻事件的影片引用.*>2<span.*來自 1 則頻道事件.*各議題合計 3 次影片引用/s);
 assert.match(html,/<details class="[^"]*"><summary[^>]*>事件與議題的引用數怎麼算？<\/summary>.*兩種引用數不能相加.*<\/details>.*<article/s);
 assert.match(html,/引用至少 2 支影片.*只列 1 支影片.*跨事件或跨議題可重複/s);
 const regrouped=render(createElement(AiDailyBoard,{data:day([topic],{condition:'blue',source:'channel-summaries',sourceStats:stats}),dated:true}));
 assert.doesNotMatch(regrouped,/引用至少 2 支影片/);
 assert.match(regrouped.split('<details')[0]!,/事件有標題即可/);
 assert.match(regrouped,/同一影片在同一議題只算一次/);
});

test('daily source explains stored evidence, missing snapshots and regrouped topics beside counts',()=>{
 const source=(extra:Partial<AiDaysData>)=>render(createElement(AiDailyBoard,{data:day([topic],extra),dated:true})).split('<details')[0]!;
 assert.match(source({}),/已存彙整.*當時的頻道名單.*href="\/ai\/days\/2026-10-20\/prompt".*最新單日摘要.*至少 2 支影片/);
 assert.match(source({lineage:{state:'immutable-snapshot',runId:'abc'}}),/生成當時的摘要快照/);
 assert.match(source({lineage:{state:'snapshot-unavailable',runId:null}}),/來源快照無法讀取/);
 const grouped=source({source:'channel-summaries',dailyId:null,condition:'blue'});
 assert.match(grouped,/重新分組.*href="\/ai\/days\/2026-10-20\/blue\/prompt".*至少 1 支影片/);
 assert.doesNotMatch(grouped,/已存彙整/);
});
