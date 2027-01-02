import { hash } from '../api/src/keyword-review/domain.js';
import { buildVideoIndex } from './video-index.js';
import {computeRanking,exclusions} from './video-ranking.js';
import {randomUUID} from 'node:crypto';
import type {RowDataPacket} from 'mysql2/promise';
import { readFileSync,writeFileSync,renameSync } from 'node:fs';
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

type Candidate=Awaited<ReturnType<typeof refresh>>;
let current:Candidate|undefined=store.currentCandidate();
let vocabulary=current?.candidate.snapshot;
let labels=vocabulary?.terms.map(t=>t.term);
let nextFull=0, nextUpdate=0, nextReview=0, nextPrune=0, nextWarm=0;
let busy=false;
const signal=shutdown.signal;
async function update(full:boolean,reviewOnly=false){
    const result=full?await refresh():current;
    if(!result)return;
    const {active,candidate}=result,{snapshot,provenance}=candidate;
    const db=await connect();
    try{
        await db.query('SET SESSION max_statement_time=10');
        const last=store.publication();
        let slot=last?.slot??0, pools=store.rankingInputs()?.pools;
        if(reviewOnly){
            if(!last||!pools||last.version!==snapshot.id)return;
        }else{
            phase='registration';
            const register=path+'.register.json';
            const registered=async()=>Number((await db.execute<RowDataPacket[]>(
                "SELECT COUNT(*) n FROM ts_vocabulary_runs WHERE id=? AND status='catalog'",[snapshot.id]))[0][0].n)>0;
            if(!await registered()){
                writeFileSync(register+'.tmp',JSON.stringify({id:snapshot.id,active:active.id,checksum:active.checksum,
                    base:provenance.base,publishedAt:snapshot.publishedAt,terms:snapshot.terms.map(t=>t.term)}),{mode:0o600});
                renameSync(register+'.tmp',register);
            }
            const anchor=new Date();
            const range=rankingPoolWindows(anchor);
            phase='eligibility';
            pools={today:await news.load(range.today),week:await news.load(range.week)};
            slot=last?.slot===0?1:0;
            phase='videos';
            const meta=await buildVideoIndex(store.videoPath(slot),db,snapshot,anchor,
                AbortSignal.any([signal,AbortSignal.timeout(20*60000)]),n=>console.log('VIDEO_INDEX_PROGRESS',n),
                !full&&last?.version===snapshot.id?store.videoPath(last.slot):undefined);
            console.log('VIDEO_INDEX_STAGED',meta.version,meta.videos,full?'full':'incremental');
            phase='registration';
            for(let i=0;!await registered();i++){
                if(i>=12)throw Error('Unregistered version');
                await delay(5000,undefined,{signal});
            }
        }
        phase='ranking';
        const excluded=await exclusions(db);
        if(reviewOnly&&JSON.stringify(excluded)===JSON.stringify(store.rankingInputs()?.excluded))return;
        const windows=computeRanking(store.videoPath(slot),snapshot,pools,excluded);
        // Serialize only the final validation and SQLite commit with editorial writes.
        // Both connections reach the same MariaDB instance via distinct facades.
        const lock=hash({namespace:'ts-keyword-review',schema:'youtube_board_ts'});
        const [locked]=await db.execute<RowDataPacket[]>('SELECT GET_LOCK(?,5) AS acquired',[lock]);
        if(Number(locked[0]?.acquired)!==1)throw Error('Review busy');
        // The dedicated connection is destroyed in finally, releasing the lock even on failure.
        if(JSON.stringify(excluded)!==JSON.stringify(await exclusions(db)))throw Error('Review changed');
        signal.throwIfAborted();
        phase='publish';
        if(store.installVocabulary(active,candidate,{slot,windows,pools,excluded,revision:randomUUID()}))nextWarm=0;
        current=result;vocabulary=snapshot;labels=snapshot.terms.map(t=>t.term);
        if(!reviewOnly){
            nextUpdate=Date.parse(pools.week.provenance.window.until)+600000;
            if(full)nextFull=Date.parse(pools.week.provenance.window.until)+3600000;
        }
        console.log('CATALOG_READY',snapshot.id,slot,windows.keywords.sourceVideos,windows.keywords.rows.length,
            windows.keywordToday.rows.length,reviewOnly?'review':full?'full':'incremental',new Date(nextUpdate).toISOString());
    }finally{db.destroy();}
}
while(!stopped){
    const now=Date.now();
    if(!busy && (now>=nextFull||now>=nextUpdate||now>=nextReview)){
        const full=now>=nextFull,reviewOnly=!full&&now<nextUpdate;
        busy=true;
        void update(full,reviewOnly).catch(error=>{
            if(!stopped)console.error('CATALOG_FAILED',phase,/^[A-Z0-9_]+$/.test(error?.code)?error.code:'invalid_source');
            if(full)nextFull=Date.now()+300000;
            if(!reviewOnly)nextUpdate=Date.now()+300000;
        }).finally(()=>{busy=false;nextReview=Date.now()+15000;});
    }
    if (now>=nextPrune) {
        store.prune(now);
        nextPrune = now + 300000;
    }
    const claim = store.claim(now);
    if (!claim) {
        if (now>=nextWarm && (vocabulary?.coverage === 'trend-vocabulary' || !busy)) {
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
            const generation=vocabulary,claimLabels=labels!;
            const result = await buildDay(db, claim, generation);
            if(generation.id!==vocabulary.id)throw Error('Vocabulary changed');
            store.publish(
                claim,
                result,
                claimLabels,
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
