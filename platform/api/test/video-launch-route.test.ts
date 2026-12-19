import { MySqlDialect } from 'drizzle-orm/mysql-core';
import { describe, it, expect } from 'vitest';
import { buildApp } from '../src/app.js';
import { DataSourceUnavailable, type Reader } from '../src/db/client.js';
import { registerVideoAnalytics } from '../src/reports/video-analytics.js';
import { PUBLIC_ENDPOINTS } from '../src/public-api/catalog.js';
import { responseValidator } from '../../tools/check-openapi.js';

const dialect = new MySqlDialect();
const path = '/api/v1/videos/AbC_Xyz-001/launch';
const target = {pk: 22, u_id: 17, channelId: 'UC_TEST', duration: 300, publishedAt: '2026-01-31 19:30:00'};
function fixture() {
    const calls: string[] = [];
    let failOnce = true;
    const reader: Reader = {
        close: async () => {},
        async rows(statement) {
            const {sql, params} = dialect.sqlToQuery(statement);
            calls.push(sql);
            if (sql.includes('urt_video_log')) return [
                {videoId: 'AbC_Xyz-001', themonth: '2026-02-01', payload: '{"2026-02-01":{"view":45}}'},
            ] as never;
            if (sql.includes('UNION ALL')) return [];
            const id = params.find(p => typeof p === 'string');
            if (id === 'retry' && failOnce) { failOnce = false; throw new DataSourceUnavailable(); }
            if (id === 'missing') return [];
            return [{...target, videoId: id}] as never;
        },
    };
    return {reader, calls};
}

describe('GET /videos/:id/launch', () => {
    it('coalesces requests, separates case, validates v1 and never reads comments or a present-day count', async () => {
        const {reader, calls} = fixture();
        const app = buildApp({reader, dataset: 'fixture'});
        try {
            const [a,b] = await Promise.all([app.inject(path), app.inject(path)]);
            expect([a.statusCode,b.statusCode]).toEqual([200,200]);
            expect(a.json().data).toEqual(b.json().data);
            const validate = responseValidator(PUBLIC_ENDPOINTS.find(e => e.path === '/api/v1/videos/:id/launch')!);
            expect(validate(a.json()), JSON.stringify(validate.errors)).toBe(true);
            expect(a.json().data.points[0].target).toMatchObject({views:45, start:'2026-01-31T11:30:00.000Z'});
            expect(a.json().meta.updatedAt).toBeNull();
            expect(a.headers['cache-control']).toContain('s-maxage=60');
            const again = await app.inject({url:path,headers:{cookie:'unused=1'}});
            expect(again.headers['cache-control']).toBe('private, no-store');
            expect(calls.length).toBe(3);
            const other = await app.inject(path.replace('AbC', 'abc'));
            expect(other.json().data).toMatchObject({id:'abc_Xyz-001'});
            expect(other.json().data.points[0].target).toBeNull();
            expect(calls.length).toBe(6);
            expect(calls.join(' ')).not.toMatch(/urt_comment|urt_video_schedule|viewCount/);
        } finally { await app.close(); }
    });
    it('rejects unsupported inputs and does not cache failure', async () => {
        const {reader, calls} = fixture();
        const app = buildApp({reader, dataset:'fixture'});
        try {
            for (const url of [path+'?limit=1', path.replace('AbC','bad!')])
                expect((await app.inject(url)).statusCode).toBe(400);
            expect(calls.length).toBe(0);
            expect((await app.inject('/api/v1/videos/missing/launch')).statusCode).toBe(404);
            const retry = '/api/v1/videos/retry/launch';
            expect((await app.inject(retry)).statusCode).toBe(503);
            expect((await app.inject(retry)).statusCode).toBe(200);
        } finally { await app.close(); }
    });
    it('refreshes at Taipei midnight even with a warm process cache', async () => {
        const {reader, calls} = fixture();
        let now = new Date('2026-02-01T15:59:59Z');
        let read!: () => Promise<unknown>;
        registerVideoAnalytics((route, handler) => {
            if (route.endsWith('/launch')) read = () => handler({id:'AbC_Xyz-001'}, {});
        }, reader, () => now);
        expect(await read()).toMatchObject({points:expect.arrayContaining([expect.objectContaining({days:1,closed:false,target:null})])});
        now = new Date('2026-02-01T16:00:00Z');
        expect(await read()).toMatchObject({points:expect.arrayContaining([expect.objectContaining({days:1,closed:true,target:expect.objectContaining({views:45})})])});
        expect(calls.length).toBe(6);
    });
});
