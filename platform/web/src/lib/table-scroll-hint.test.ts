import assert from 'node:assert/strict';
import test from 'node:test';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import TableScroller from '../components/TableScroller';
import {channelScrollStops} from './channel-scroll';

test('wide tables retain a native scrollport and footer without a second toolbar',()=>{
 const html=renderToStaticMarkup(createElement(TableScroller,{label:'候選人比較表',footer:'下一頁',children:createElement('table',null,createElement('tbody',null,createElement('tr',null,createElement('td',null,'候選人甲'))))}));
 assert.match(html,/overflow-x-auto.*候選人甲.*<\/section>.*下一頁/);
 assert.doesNotMatch(html,/左右捲動表格|<button|role="group"/);
});

test('channel comparison ends at the first whole metric that fits beside the sticky name', () => {
 const widths = [123,72,72,72,96,108,96,108,96,108,96,96];
 assert.deepEqual(channelScrollStops(widths, 916), [0,123,195,267]);
 assert.deepEqual(channelScrollStops([100,88,88], 190), [0,100]);
 assert.deepEqual(channelScrollStops([100,0,88,0,88], 176), [0,100]);
 assert.deepEqual(channelScrollStops([100,0,88], 188), [0]);
 assert.deepEqual(channelScrollStops([0,0], 0), [0]);
});

test('channel scroll range keeps fractional and oversized columns reachable', () => {
 const stops = channelScrollStops([115.25,64,64,64,88,100,88], 190);
 assert.deepEqual(stops,[0,115.25,179.25,243.25,307.25,395.25]);
 assert.deepEqual(channelScrollStops([80,160], 140), [0,80,100]);
});
