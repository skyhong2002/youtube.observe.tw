import {mayorCandidateTerms} from '../../ingestion/src/mayor-candidates.js';
import {CANDIDATE_LIST_VERSION} from '../../shared/city-definitions.js';
import type {Reader} from '../src/db/client.js';
import { expect, it } from 'vitest';
import type { RowDataPacket } from 'mysql2/promise';
import { buildApp } from '../src/app.js';
import { registerAuth } from '../src/auth/index.js';
import { registerTrendRequests } from '../src/trend-routes.js';
import { TrendStore, shiftDay } from '../src/trend-store.js';
import { taipeiDate } from '../src/reports/normalize.js';
import { authEnv, memoryAuthStore } from './auth-fixture.js';
import { aggregateTrend } from '../../runtime/trend-builder.js';
import type { VocabularySnapshot } from '../../jobs/src/vocabulary.js';

const terms = ['殺警', '案件'];
const snapshot = {
    id: 'fixture',
    source: 'https://tag.observe.tw',
    coverage: 'observed-article-window',
    matchingRule: 'youtube-quality-v2',
    terms: terms.map((term) => ({ term, key: term })),
} as VocabularySnapshot;
const now = Date.parse('2026-12-23T06:00:00Z');
const window = { kind: 'live' as const, group: 'media', from: '2026-12-13', to: '2026-12-23' };
const live = aggregateTrend(
    'live',
    [new Set([1]), new Set([2]), new Set([3])],
    [
        { u_id: 1, videoId: 'x', title: '殺警', log_json: '{"09:02":5,"09:15":8,"10:00":9}' },
        { u_id: 1, videoId: 'y', title: '殺警', log_json: '{"09:02":6}' },
        { u_id: 2, videoId: 'z', title: '案件', log_json: '{"09:02":6}' },
    ] as RowDataPacket[],
    snapshot,
);

it('shares work across accounts, overlapping windows and metrics, fences old claims and bounds admission', () => {
    const store = new TrendStore(':memory:');
    expect(store.enqueue(window, 'a', now)).toBe('offline');
    store.claim(now);
    expect(store.enqueue(window, 'a', now)).toBe('queued');
    expect(store.enqueue({ ...window, from: '2026-12-15' }, 'b', now)).toBe('shared');
    expect(store.status(window, now)).toMatchObject({ state: 'running', total: 17, completed: 0 });
    const first = store.claim(now)!;
    expect(store.claim(now + 10)).toBeUndefined();
    const next = store.claim(now + 120001)!;
    expect(next.id).not.toBe(first.id);
    expect(next.day).toBe(shiftDay(first.day, -1));
    expect(() => store.publish(first, live, terms, now + 120002)).toThrow('Lost trend lease');
    store.publish(next, live, terms, now + 120003);
    expect(store.status(window, now + 120004).completed).toBe(1);
    for (const group of ['position', 'two'])
        expect(store.enqueue({ ...window, group }, 'a', now + 120004)).toBe('queued');
    expect(store.enqueue({ ...window, group: 'all' }, 'a', now + 120004)).toBe('quota');
    expect(store.enqueue({ ...window, group: 'all' }, 'b', now + 120004)).toBe('queued');
    expect(store.enqueue({ ...window, to: '2026-12-24' }, 'b', now + 120004)).toBe('limited');
    store.close();
});

it('requires a signed reader and CSRF to create work, keeps public status anonymous and rejects oversized windows', async () => {
    const store = new TrendStore(':memory:');
    const app = buildApp({
        trends: store,
        dataset: 'fixture',
        reader: { rows: async () => [], close: async () => {} },
    });
    const auth = await registerAuth(app, {
        env: authEnv,
        store: memoryAuthStore().store,
        provider: {
            authenticate: async () => ({ sub: 'reader', email: 'reader@example.test', name: null, picture: null }),
        },
    });
    await registerTrendRequests(app, auth, store);
    const day = taipeiDate(new Date());
    const url = '/auth/keyword-trends?kind=live&group=media&to=' + day + '&from=';
    store.claim(Date.now());
    expect((await app.inject(url + shiftDay(day, -31))).statusCode).toBe(400);
    expect((await app.inject(url + day)).json().state).toBe('idle');
    const post = (headers: Record<string, string>) => app.inject({ method: 'POST', url: url + day, headers });
    expect((await post({})).statusCode).toBe(401);
    const getCookie = (r: { headers: Record<string, unknown> }, name: string) =>
        [r.headers['set-cookie']]
            .flat()
            .map(String)
            .find((v) => v.startsWith(name + '='))!
            .split(';')[0];
    const begin = await app.inject('/auth/google?next=/');
    const state = new URL(begin.headers.location!).searchParams.get('state');
    const done = await app.inject({
        url: '/auth/google/callback?code=fixture&state=' + state,
        headers: { cookie: getCookie(begin, 'yt_dev_oauth') },
    });
    const cookie = getCookie(done, 'yt_dev_session');
    const me = await app.inject({ url: '/auth/me', headers: { cookie } });
    const headers = { cookie, origin: authEnv.AUTH_PUBLIC_ORIGIN };
    expect((await post(headers)).statusCode).toBe(403);
    expect(store.claim(Date.now())).toBeUndefined();
    expect((await post({ ...headers, 'x-csrf-token': me.json().csrfToken })).json().state).toBe('running');
    const status = await app.inject(url + day);
    expect(status.headers['cache-control']).toContain('no-store');
    expect(status.json()).toEqual({ state: 'running', completed: 0, total: 7, revision: 0 });
    await app.close();
});

it('serves both seven-day reports publicly, distinguishing peaks, unseen terms, missing observations and measured zeros', async () => {
    const store = new TrendStore(':memory:');
    const app = buildApp({
        trends: store,
        dataset: 'fixture',
        clock: () => new Date(now),
        reader: { rows: async () => [], close: async () => {} },
    });
    const video = aggregateTrend(
        'video',
        [new Set([1])],
        [
            { u_id: 1, title: '殺警', description: '殺警', viewCount: 30 },
            { u_id: 1, title: '案件', description: '殺警', viewCount: null },
        ] as RowDataPacket[],
        snapshot,
    );
    store.claim(now);
    store.enqueue(window, null, now);
    store.enqueue({ ...window, group: 'position', kind: 'video' }, null, now);
    const get = async (path: string, word = '殺警') => {
        const r = await app.inject('/api/v1/keywords/' + encodeURIComponent(word) + '/' + path);
        expect(r.statusCode).toBe(200);
        return r.json().data;
    };
    const path = 'live/trends?group=media&type=tags_views&from=2026-12-13&to=2026-12-23';
    expect((await get(path)).series[0].points[0].value).toBeNull();
    for (let claim; (claim = store.claim(now)); )
        store.publish(claim, claim.kind === 'live' ? live : video, terms, now);
    const data = await get(path);
    expect(data.rows[0]).toMatchObject({ observedDays: 7, value: 98 });
    for (const [params, expected, days] of [['window=1',14,1],['window=3&aggregation=sum',42,3],['window=3&aggregation=avg',14,3]] as const) {
        const report = await get(path+'&'+params);
        expect(report.rows[0]).toMatchObject({ observedDays: days, value: expected });
        expect(report.series[0].points[0].value).toBe(expected);
        expect(report.analysis.window).toBe(String(days));
    }
    const groups = await get('groups/trends?window=3&aggregation=avg');
    expect(groups.rows[0]).toMatchObject({series_0_0:30,'series_0_0：日數':3});
    expect(groups.series[0].points[0].value).toBe(30);
    expect(data.series[1].points[0].value).toBe(0);
    expect(data.series[2].points[0].value).toBeNull();
    expect((await get(path.replace('tags_views', 'tags_video'))).rows[0].value).toBe(14);
    expect((await get(path, '未收錄')).analysis.unknownTerm).toBe(true);
    expect((await get(path, '未收錄')).rows[0].value).toBeNull();
    expect((await get('groups/trends')).rows[0].series_0_0).toBe(210);
    expect((await get('groups/trends?type=tags_video')).rows[0].series_0_0).toBe(14);
    expect((await get('groups/trends')).evidenceCoverage.unknownViewVideos).toBe(13);
    await app.close();
    store.close();
});

it('retains measured candidate zeros without treating other terms as observed in candidate-only caches', async () => {
    const day = window.to;
    const reader: Reader = {
        async rows<T>() {
            // The fixture supplies the daily record, sidecar presence and lineage for every category.
            return [{the_date:day, tags_views:'{}', present:1, status:'published', coverage:'mayor-candidates',
                vocabulary_version:`mayor-candidates-${CANDIDATE_LIST_VERSION}`}] as T[];
        },
        close:async()=>{},
    };
    const app=buildApp({dataset:'fixture',clock:()=>new Date(now),reader});
    try {
        const last=async (term:string) => (await app.inject('/api/v1/keywords/'+encodeURIComponent(term)+'/groups/trends')).json().data.rows.at(-1);
        expect(await last(mayorCandidateTerms()[0])).toMatchObject({series_0_0:0,'series_0_0：日數':1});
        expect(await last('殺警')).toMatchObject({series_0_0:null,'series_0_0：日數':0});
    } finally {await app.close();}
});
