import assert from 'node:assert/strict';
import test from 'node:test';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {StatsTable} from '../components/VideoStatsTable';

const day = (n: number) => ({date: `2026-12-${String(n).padStart(2, '0')}`, views: n * 100, likes: n, comments: null, measured: true as const});

test('daily statistics list the newest week first and fold older days under their own headers', () => {
  const html = renderToStaticMarkup(createElement(StatsTable, {rows: Array.from({length: 10}, (_, i) => day(i + 1))}));
  const [recent, older] = html.split('<details');
  assert.ok(older, 'older days fold away');
  assert.match(recent!, /<th[^>]*>累計觀看<\/th>/);
  assert.ok(recent!.indexOf('2026-12-10') < recent!.indexOf('2026-12-04'));
  assert.doesNotMatch(recent!, /2026-12-03/);
  assert.match(older!, /較早的 3 天/);
  assert.match(older!, /<thead[^>]*>.*累計觀看.*喜歡.*留言.*<\/thead>/);
  assert.match(older!, /2026-12-01/);
});

test('one stored day is still listed with its date', () => {
  const html = renderToStaticMarkup(createElement(StatsTable, {rows: [day(11)]}));
  assert.match(html, /2026-12-11/);
  assert.doesNotMatch(html, /<details/);
});
