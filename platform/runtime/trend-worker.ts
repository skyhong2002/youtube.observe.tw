import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import mysql from 'mysql2/promise';
import { TrendStore } from '../api/src/trend-store.js';
import { activeLabels, trendVocabulary } from './trend-vocabulary.js';
import { HttpSnapshotSource } from '../jobs/src/snapshot-client.js';
import { createRankedPoolClient, rankingPoolWindows } from '../api/src/reports/tag-ranked-pool.js';
import { loadVocabularySnapshot } from '../jobs/src/load-vocabulary.js';
import { buildDay } from './trend-builder.js';

const path = process.env.TS_TREND_DB;
const uri = process.env.TS_TREND_REPORTS_FILE
    ? readFileSync(process.env.TS_TREND_REPORTS_FILE, 'utf8').trim()
    : process.env.DATABASE_URL;
if (!path || !uri) throw new Error('Missing trend worker configuration');
const store = new TrendStore(path);
const shutdown = new AbortController();
let stopped = false;
function stop() {
    stopped = true;
    shutdown.abort();
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
const connect = () => mysql.createConnection({
    uri, dateStrings:true, connectTimeout:5000, supportBigNumbers:true, bigNumberStrings:true,
});
const news = createRankedPoolClient({ timeoutMs:45000 });
const source = new HttpSnapshotSource(fetch,{},shutdown.signal);
let phase = 'manifest';
async function refresh() {
    phase = 'manifest';
    const manifest = await source.current();
    phase = 'active';
    let active = store.activeLabels();
    if (!active || active.id !== manifest.id || active.checksum !== manifest.active?.sha256)
        active = await activeLabels(source, manifest);
    phase = 'news';
    const pool = await news.load(rankingPoolWindows(new Date()).week);
    phase = 'base';
    const db = await connect();
    try {
        await db.query('SET SESSION max_statement_time=10');
        const base = await loadVocabularySnapshot(db);
        return {active, candidate:trendVocabulary(base,active,pool,new Date())};
    } finally {
        db.destroy();
    }
}

let vocabulary = store.currentVocabulary();
let labels = vocabulary?.terms.map(t=>t.term);
let nextRefresh = 0, nextPrune = 0, nextWarm = 0;
let refreshing = false, staged: Awaited<ReturnType<typeof refresh>> | undefined;
while (!stopped) {
    const now = Date.now();
    // Download in the background, then switch generations only between day claims.
    if (staged) {
        const {active,candidate} = staged;
        staged = undefined;
        try {
            if (store.installVocabulary(active,candidate)) {
                vocabulary = candidate.snapshot;
                labels = vocabulary.terms.map(t=>t.term);
                nextWarm = 0;
            }
            console.log('TREND_VOCABULARY_READY',candidate.snapshot.id,active.id,labels?.length);
            nextRefresh = now + 3600000;
        } catch {
            console.error('TREND_VOCABULARY_FAILED','publish');
            nextRefresh = now + 300000;
        }
    }
    if (!refreshing && now >= nextRefresh) {
        refreshing = true;
        void refresh().then(result=>{ staged=result; }).catch(()=>{
            console.error('TREND_VOCABULARY_FAILED',phase);
            nextRefresh = Date.now()+300000;
        }).finally(()=>{refreshing=false;});
    }
    if (now>=nextPrune) {
        store.prune(now);
        nextPrune = now + 300000;
    }
    const claim = store.claim(now);
    if (!claim) {
        if (now>=nextWarm && (vocabulary?.coverage === 'trend-vocabulary' || !refreshing)) {
            if (store.warm(now, vocabulary?.coverage === 'trend-vocabulary')) continue;
            nextWarm = now+60000;
        }
        await delay(2000);
        continue;
    }
    // The container restarts on a stuck driver. Its lease is reclaimable after 2 min.
    const watchdog = setTimeout(() => process.exit(1), 90000);
    try {
        const db = await connect();
        try {
            await db.query('SET SESSION max_statement_time=10');
            if (!vocabulary) {
                vocabulary = await loadVocabularySnapshot(db);
                labels = vocabulary.terms.map(t=>t.term);
            }
            const result = await buildDay(db, claim, vocabulary);
            store.publish(
                claim,
                result,
                labels!,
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
    await delay(claim.kind === 'live' ? 250 : 500);
}
store.close();
