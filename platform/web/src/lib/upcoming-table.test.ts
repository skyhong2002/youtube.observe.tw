import assert from 'node:assert/strict';
import test from 'node:test';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {ImageConfigContext} from 'next/dist/shared/lib/image-config-context.shared-runtime';
import {imageConfigDefault} from 'next/dist/shared/lib/image-config';
import config from '../../next.config';
import {UpcomingTable} from '../components/DataViews';

const row = {id: 'Gp_gqAaKXQ4', title: '預告標題', channelId: 12, channelTitle: '頭條開講', channelAvatar: null, scheduledAt: '2026-12-12T20:30:00.000Z', updatedAt: null};

test('upcoming streams render as a video table with thumbnail, channel and scheduled time', () => {
  const html = renderToStaticMarkup(createElement(ImageConfigContext.Provider, {value: {...imageConfigDefault, ...config.images}}, createElement(UpcomingTable, {rows: [row, {...row, id: 'aiezpbu7_Oc', channelId: null, channelTitle: '舊版 API 頻道'}]})));
  assert.match(html, /<th[^>]*>影片<\/th><th>頻道<\/th><th>預定開播<\/th>/);
  assert.match(html, /<img[^>]*Gp_gqAaKXQ4/);
  assert.match(html, /href="\/videos\/Gp_gqAaKXQ4"[^>]*>預告標題<\/a>/);
  assert.match(html, /href="\/channels\/12"/);
  assert.match(html, /<time dateTime="2026-12-12T20:30:00.000Z">2026\/12\/13 上午04:30<\/time>/);
  assert.match(html, /<span[^>]*>舊版 API 頻道<\/span>/, 'a row without a channel id keeps its name as text');
});
