import assert from 'node:assert/strict';
import test from 'node:test';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import TableScroller from '../components/TableScroller';
import {TableScrollHint,type TableScrollPosition} from '../components/TableScrollHint';
import {channelScrollStops, channelScrollTarget} from './channel-scroll';

test('scroll guidance requires measured overflow, including both directions at the end',()=>{
 for(const position of [undefined,'none'] as const)assert.equal(renderToStaticMarkup(createElement(TableScrollHint,{position})),'');
 for(const position of ['start','middle','end'] satisfies TableScrollPosition[]){
  const html=renderToStaticMarkup(createElement(TableScrollHint,{position}));
  assert.match(html,/左右捲動表格可查看其餘欄位/);
  assert.match(html,/sm:hidden/);assert.match(html,/dark:text-zinc-400/);
 }
});
test('SSR keeps comparison content and never claims a scroll affordance before measuring geometry',()=>{
 const html=renderToStaticMarkup(createElement(TableScroller,{showMobileScrollHint:true,label:'候選人比較表',children:createElement('table',null,createElement('tbody',null,createElement('tr',null,createElement('td',null,'候選人甲'))))}));
 assert.match(html,/候選人甲/);assert.match(html,/overflow-x-auto/);
 assert.doesNotMatch(html,/左右捲動表格可查看其餘欄位/);
});

test('wide desktop reports keep overflow guidance visible at both widths',()=>{
 const html=renderToStaticMarkup(createElement(TableScrollHint,{position:'start',allSizes:true}));
 assert.match(html,/左右捲動表格/);assert.doesNotMatch(html,/sm:hidden/);
 assert.equal(renderToStaticMarkup(createElement(TableScrollHint,{position:'none',allSizes:true})), '');
});

test('chronological rankings explain the visible end and where earlier dates are',()=>{
 const hint=(position:TableScrollPosition)=>renderToStaticMarkup(createElement(TableScrollHint,{position,latestAtEnd:true,allSizes:true}));
 assert.equal(hint('none'),'');
 assert.match(hint('end'),/已到最新日期，向左查看較早日期/);
 assert.match(hint('middle'),/向左看較早日期，向右看較新日期/);
 assert.match(hint('start'),/已到最早日期，向右查看較新日期/);
});

test('channel comparison ends at the first whole metric that fits beside the sticky name', () => {
 const widths = [123,72,72,72,96,108,96,108,96,108,96,96];
 assert.deepEqual(channelScrollStops(widths, 916), [0,123,195,267]);
 assert.deepEqual(channelScrollStops([100,88,88], 190), [0,100]);
 assert.deepEqual(channelScrollStops([100,0,88,0,88], 176), [0,100]);
 assert.deepEqual(channelScrollStops([100,0,88], 188), [0]);
 assert.deepEqual(channelScrollStops([0,0], 0), [0]);
});

test('channel paging covers partial columns in either direction, including fractional scroll positions', () => {
 const stops = channelScrollStops([115.25,64,64,64,88,100,88], 190);
 assert.equal(channelScrollTarget(stops, 0, 190, 1), 179.25);
 assert.equal(channelScrollTarget(stops, 179, 190, 1), 307.25);
 assert.equal(channelScrollTarget(stops, 307, 190, 1), 395.25);
 assert.equal(channelScrollTarget(stops, 395, 190, -1), 243.25);
 assert.equal(channelScrollTarget(stops, 179, 190, -1), 0);
 assert.deepEqual(channelScrollStops([80,160], 140), [0,80,100]);
});
