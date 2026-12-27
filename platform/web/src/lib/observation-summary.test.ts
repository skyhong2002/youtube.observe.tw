import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createElement as h} from 'react';
import {renderToStaticMarkup as render} from 'react-dom/server';
import {CategorySummary,ChannelSummary,LiveSummary} from '../components/ObservationSummary';

test('homepage category summary distinguishes total views gained from the median per channel',()=>{
 const category={id:13,kind:'channel' as const,name:'新聞',channels:2,weeklyViews:51,median:25.5,average:25.5};
 const html=render(h(CategorySummary,{category}));
 assert.match(html,/href="\/tags\/13\/channels"/);
 assert.match(html,/合計增加 51 次觀看.*中位數為 25.5 次/);
 assert.equal(render(h(CategorySummary,{})),'');
});
test('channel comparison calculates the gap, handles ties and omits unavailable observations',()=>{
 const a={id:1,title:'甲',weeklyViews:1234},b={id:2,title:'乙',weeklyViews:0};
 const html=render(h(ChannelSummary,{rows:[a,b]}));
 assert.match(html,/href="\/channels\/1".*href="\/channels\/2".*相差 1,234 次/);
 assert.match(render(h(ChannelSummary,{rows:[a,{...b,weeklyViews:1234}]})),/並列第一/);
 assert.equal(render(h(ChannelSummary,{rows:[a,{...b,weeklyViews:null}]})),'');
 assert.equal(render(h(ChannelSummary,{rows:[]})),'');
});
test('live comparison uses the same stream and omits partial or inconsistent peaks',()=>{
 const asOf='2026-12-27T16:05:00Z';
 const stream={updatedAt:'2026-12-27T16:01:00Z',id:'Video000001',channelTitle:'甲',currentViewers:3200,todayPeak:4000};
 assert.match(render(h(LiveSummary,{asOf,stream})),/href="\/videos\/Video000001".*3,200 人在線.*少 800 人/);
 assert.match(render(h(LiveSummary,{asOf,stream:{...stream,todayPeak:3200}})),/達到觀測日峰值/);
 for(const change of [{partialLogEvidence:true},{todayPeak:2000},{updatedAt:null},{updatedAt:'2026-12-27T15:59:59Z'}])assert.equal(render(h(LiveSummary,{asOf,stream:{...stream,...change}})),'');
});
