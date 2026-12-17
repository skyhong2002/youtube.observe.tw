import assert from 'node:assert/strict';
import test from 'node:test';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {StatsTable} from '../components/VideoStatsTable';
import {videoReportTabs} from './video-navigation';

const day = (n: number) => ({date: `2026-12-${String(n).padStart(2, '0')}`, views: n * 100, likes: n, comments: null, measured: true as const});

test('daily statistics list the newest week first and fold older days into the same table', () => {
  const html = renderToStaticMarkup(createElement(StatsTable, {rows: Array.from({length: 10}, (_, i) => day(i + 1))}));
  assert.equal(html.split('<table').length, 2, 'one table, so older rows share its headers and widths');
  assert.equal(html.split('<thead').length, 2);
  const [, recent = '', older = ''] = html.split('<tbody');
  assert.ok(recent.indexOf('2026-12-10') < recent.indexOf('2026-12-04'));
  assert.doesNotMatch(recent, /2026-12-03/);
  assert.match(older, /^[^>]*id="older-days"[^>]*class="hidden /);
  assert.match(older, /2026-12-03.*2026-12-01/);
  assert.match(html, /<summary aria-controls="older-days"[^>]*>.*較早的 3 天/);
});

test('one stored day is still listed with its date', () => {
  const html = renderToStaticMarkup(createElement(StatsTable, {rows: [day(11)]}));
  assert.match(html, /2026-12-11/);
  assert.doesNotMatch(html, /<details/);
});

test('video overview links to its dedicated historical analysis report', () => {
  assert.deepEqual(videoReportTabs('A/B', '/videos/A%2FB'), [
    {href:'/videos/A%2FB', label:'影片概覽'},
    {href:'/videos/A%2FB/analytics', label:'觀測分析'},
  ]);
});
