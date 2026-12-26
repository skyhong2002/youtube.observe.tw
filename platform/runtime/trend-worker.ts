import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import mysql from 'mysql2/promise';
import { TrendStore, shiftDay } from '../api/src/trend-store.js';
import { taipeiDate } from '../api/src/reports/normalize.js';
import { loadVocabularySnapshot } from '../jobs/src/load-vocabulary.js';
import { buildDay } from './trend-builder.js';

const path = process.env.TS_TREND_DB;
const uri = process.env.TS_TREND_REPORTS_FILE
    ? readFileSync(process.env.TS_TREND_REPORTS_FILE, 'utf8').trim()
    : process.env.DATABASE_URL;
if (!path || !uri) throw new Error('Missing trend worker configuration');
const store = new TrendStore(path);
let stopped = false,
    nextWarm = 0;
process.on('SIGTERM', () => {
    stopped = true;
});
process.on('SIGINT', () => {
    stopped = true;
});
let vocabulary: Awaited<ReturnType<typeof loadVocabularySnapshot>> | undefined,
    loadedAt = 0;
while (!stopped) {
    const now = Date.now();
    const claim = store.claim(now);
    if (now >= nextWarm) {
        store.prune(now);
        const to = taipeiDate(new Date(now));
        for (const [kind, group, days] of [
            ['live', 'media', 21],
            ['live', 'position', 11],
            ['video', 'position', 7],
        ] as const)
            store.enqueue({ kind, group, from: shiftDay(to, 1 - days), to }, null, now);
        nextWarm = now + 300000;
    }
    if (!claim) {
        await delay(3000);
        continue;
    }
    // The container restarts on a stuck driver. Its lease is reclaimable after 2 min.
    const watchdog = setTimeout(() => process.exit(1), 90000);
    try {
        const db = await mysql.createConnection({
            uri,
            dateStrings: true,
            connectTimeout: 5000,
            supportBigNumbers: true,
            bigNumberStrings: true,
        });
        try {
            await db.query('SET SESSION max_statement_time=10');
            if (!vocabulary || now - loadedAt > 900000) {
                vocabulary = await loadVocabularySnapshot(db);
                loadedAt = now;
            }
            const result = await buildDay(db, claim, vocabulary);
            store.publish(
                claim,
                result,
                vocabulary.terms.map((t) => t.term),
                Date.now(),
            );
            console.log('TREND_READY', claim.id, Date.now() - now, result.values.size);
        } finally {
            db.destroy();
        }
    } catch (error) {
        store.fail(claim, Date.now());
        const code = String((error as { code?: string }).code ?? '');
        console.error('TREND_FAILED', claim.id, /^[A-Z0-9_]+$/.test(code) ? code : 'invalid_source');
    } finally {
        clearTimeout(watchdog);
    }
    await delay(500);
}
store.close();
