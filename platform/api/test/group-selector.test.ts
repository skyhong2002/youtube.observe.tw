import { MySqlDialect } from 'drizzle-orm/mysql-core';
import { expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import type { Reader } from '../src/db/client.js';

it('keeps selective date ranges and constrains long group lookups by the canonical non-empty tag set', async () => {
    const dialect = new MySqlDialect();
    const queries: { sql: string; params: unknown[] }[] = [];
    const reader: Reader = {
        async rows(query) {
            const q = dialect.sqlToQuery(query);
            if (q.sql.includes('FROM urt_show_tag_date')) queries.push(q);
            return [];
        },
        async close() {},
    };
    const app = buildApp({ reader, clock: () => new Date('2210-12-27T00:00:00Z') });
    async function first(path: string) {
        queries.length = 0;
        const response = await app.inject('/api/v1/groups/' + path);
        expect(response.statusCode).toBe(200);
        expect(queries.length).toBeGreaterThan(0);
        return queries[0]!;
    }
    try {
        const short = await first('media/ranking?days=179');
        expect(short.sql).not.toContain('WHERE tagid=');
        const long = await first('media/ranking?days=180');
        expect(long.sql).toContain("WHERE tagid=? AND COALESCE(tagid,'')=?");
        expect(long.params.slice(0, 4)).toEqual(['53', '53', '', '']);
        expect(long.sql.replace('tagid=? AND ', '')).toBe(short.sql);
        const explicit = await first('two/trends?days=1&from=2210-01-01&to=2210-12-27');
        expect(explicit.params).toEqual(['9,48', '9,48', '', '', '2209-12-26', '2210-12-27']);
        const orOnly = await first('all/ranking?days=366');
        expect(orOnly.sql).toBe(short.sql);
        expect(orOnly.params.slice(0, 3)).toEqual(['', '1,2,13,14', '']);
    } finally {
        await app.close();
    }
});
