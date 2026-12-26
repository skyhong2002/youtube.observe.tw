import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {LiveStreamNavigation} from '../components/LiveStreamNavigation';
import {publicDataClass} from './public-data';
import {publicRenderDecision} from './public-render';
import {familyTabs} from './report-navigation';
import {resolveRoute} from './routes';

test('home and live views offer the same native destinations and identify the selected page', () => {
    for (const current of [undefined, 'current', 'upcoming'] as const) {
        const html = renderToStaticMarkup(createElement(LiveStreamNavigation, {current}));
        assert.match(html, /<nav aria-label="直播觀測"/);
        const links = [...html.matchAll(/<a([^>]+)>(.*?)<\/a>/g)];
        assert.equal(links.length, 2);
        for (const [i, view, label] of [[0, 'current', '即時直播'], [1, 'upcoming', '直播預告']] as const) {
            const [, attrs, body] = links[i]!;
            assert.match(attrs, new RegExp(`href="/live/${view}"`));
            assert.ok(body.endsWith(label));
            assert.equal(attrs.includes('aria-current="page"'), current === view);
            assert.doesNotMatch(attrs, /tabIndex|role=/i);
        }
    }
});

test('live reports distinguish the scoped ranking from the unfiltered live link', () => {
    const scope = {or: '1,2,12,13,14,81', hours: '24'};
    const ranking = familyTabs('/live/current', scope).find(tab => tab.href.split('?')[0] === '/live/current');
    assert.ok(ranking);
    assert.equal(ranking.label, '最新觀測排行');
    assert.deepEqual(Object.fromEntries(new URL(ranking.href, 'https://example.test').searchParams), scope);
});

test('the schedule resolves through the public report path with the live data cache period', () => {
    const url = new URL('https://example.test/live/upcoming');
    assert.equal(resolveRoute(['live', 'upcoming'])?.apiPath, 'live/upcoming');
    assert.equal(publicDataClass('live/upcoming'), 'live');
    assert.deepEqual(publicRenderDecision(url, 'GET'), {kind: 'render', target: null, eligible: 'report'});
    url.searchParams.set('q', 'test');
    assert.deepEqual(publicRenderDecision(url, 'GET'), {kind: 'render', target: 'filtered', eligible: null});
});

test('the scriptless gateway fallback starts with a skip link to focusable main and retries the same URL', () => {
    const fallback = readFileSync(new URL('../../public/errors/unavailable.html', import.meta.url), 'utf8');
    assert.match(fallback, /<body>\s*<a class="skip-link" href="#main">跳至主要內容<\/a>\s*<header\b/);
    assert.match(fallback, /<main id="main" class="page" tabindex="-1">/);
    assert.match(fallback, /<a class="primary" href="">重新讀取這一頁<\/a>/);
});

test('the gateway fallback shortcuts match both canonical live destinations', () => {
    const fallback = readFileSync(new URL('../../public/errors/unavailable.html', import.meta.url), 'utf8');
    assert.match(fallback, /<a href="\/live\/current">即時直播<\/a>/);
    assert.match(fallback, /<a href="\/live\/upcoming">直播預告<\/a>/);
    assert.equal([...fallback.matchAll(/<a href="\/live\/current\?or=1,2,12,13,14,81">直播<\/a>/g)].length, 2);
});

test('scriptless gateway links the full research navigation on desktop and phones',async()=>{
 const {NAV_GROUPS,REPORT_NAV_GROUPS,RESEARCH_LINKS}=await import('./site-nav');
 const fallback=readFileSync(new URL('../../public/errors/unavailable.html',import.meta.url),'utf8').split('</header>')[0]!;
 for(const {href} of [...NAV_GROUPS.flatMap(group=>group.links),...RESEARCH_LINKS]){
  assert.equal(fallback.split('<li><a href="'+href+'"').length-1,2,href);
 }
 const groups=[...fallback.matchAll(/<nav [^>]*aria-label="主要導覽[^"]*">([\s\S]*?)<\/nav>/g)];
 assert.equal(groups.length,2);
 for(const [,nav] of groups){
  const links=[...nav!.matchAll(/<a href="([^"]+)"/g)].map(m=>m[1]);
  assert.deepEqual(links.slice(0,9),REPORT_NAV_GROUPS.flatMap(group=>group.links.map(link=>link.href)));
  for(const {label} of REPORT_NAV_GROUPS)assert.ok(nav!.includes('aria-label="'+label+'"'));
 }
 assert.match(fallback,/href="\/login">登入/);
 assert.doesNotMatch(fallback,/<script|<form/);
});

test('grouped live navigation lists all destinations once and keeps the scoped report selected',async()=>{
 const {Tabs}=await import('../components/ReportUI');
 const active='/live/current',items=familyTabs(active,{q:'交通',hours:'24'});
 const html=renderToStaticMarkup(createElement(Tabs,{active,items}));
 assert.match(html,/現在與預告.*直播預告.*歷史排行.*期間排行.*趨勢分析.*每日趨勢/s);
 assert.equal(html.match(/aria-current="page"/g)?.length,1);
 assert.equal(html.match(/<a /g)?.length,items.length);
 assert.match(html,/current\?q=%E4%BA%A4%E9%80%9A&amp;hours=24/);
});
