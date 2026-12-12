import assert from 'node:assert/strict';
import test from 'node:test';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {SeriesCompareChart} from '../components/SeriesCompareChart';
import {shareSeries} from './series-compare';

const series = ['泛藍', '泛白', '泛綠', '泛紅'].map(name => ({name, unit: '最高線上人數總合／日', points: [{time: '2026-12-12', value: 12}]}));

test('daily trend puts only the text switch beside its heading, outside the plot', () => {
  const html = renderToStaticMarkup(createElement(SeriesCompareChart, {series, label: '陣營政黨', shareHeading: '每日趨勢'}));
  const caption = html.match(/<figcaption[^>]*>(.*?)<\/figcaption>/)?.[1] ?? '';
  assert.match(caption, /<h2[^>]*>每日趨勢<\/h2>/);
  assert.match(caption, /aria-pressed="true"[^>]*>數值<\/button>/);
  assert.match(caption, /aria-pressed="false"[^>]*>比例<\/button>/);
  assert.doesNotMatch(caption, /<svg|<input|role="img"/);
  assert.match(html, /<\/figcaption>.*role="img"/);
});

test('plain comparisons and empty daily reports have no mode switch', () => {
  const comparison = renderToStaticMarkup(createElement(SeriesCompareChart, {series, label: '用詞走勢圖'}));
  assert.doesNotMatch(comparison, /<figcaption|<button/);
  const empty = renderToStaticMarkup(createElement(SeriesCompareChart, {series: [], label: '陣營政黨', shareHeading: '每日趨勢'}));
  assert.match(empty, /每日趨勢.*尚無有效觀測值/);
  assert.doesNotMatch(empty, /<button/);
});

test('shareSeries divides each value by the visible total per date', () => {
  assert.deepEqual(shareSeries([[30, 10], [70, 30]]), [[30, 25], [70, 75]]);
});

test('shareSeries leaves a date blank when any visible series is missing or the total is zero', () => {
  assert.deepEqual(shareSeries([[1, null, 0], [3, 5, 0]]), [[25, null, null], [75, null, null]]);
});

test('shareSeries renormalises over visible series only', () => {
  assert.deepEqual(shareSeries([[20], [30], [null]], [true, true, false]), [[40], [60], [null]]);
});
