import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {LiveStreamNavigation} from '../components/LiveStreamNavigation';
import {publicDataClass} from './public-data';
import {publicRenderDecision} from './public-render';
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

test('the schedule resolves through the public report path with the live data cache period', () => {
    const url = new URL('https://example.test/live/upcoming');
    assert.equal(resolveRoute(['live', 'upcoming'])?.apiPath, 'live/upcoming');
    assert.equal(publicDataClass('live/upcoming'), 'live');
    assert.deepEqual(publicRenderDecision(url, 'GET'), {kind: 'render', target: null, eligible: 'report'});
    url.searchParams.set('q', 'test');
    assert.deepEqual(publicRenderDecision(url, 'GET'), {kind: 'render', target: 'filtered', eligible: null});
});

test('the gateway fallback shortcuts match both canonical live destinations', () => {
    const fallback = readFileSync(new URL('../../public/errors/unavailable.html', import.meta.url), 'utf8');
    assert.match(fallback, /<a href="\/live\/current">即時直播<\/a>/);
    assert.match(fallback, /<a href="\/live\/upcoming">直播預告<\/a>/);
    assert.equal([...fallback.matchAll(/<a href="\/live\/current\?or=1,2,12,13,14,81">直播<\/a>/g)].length, 2);
});
