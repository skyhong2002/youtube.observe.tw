import type {KeywordWindows} from './reports/home-exploration.js';
import type {Pools} from '../../runtime/video-ranking.js';
export interface Publication {slot:number;revision:string;windows:KeywordWindows;pools:Pools;excluded:string[]}
import type { ActiveLabels, trendVocabulary } from '../../runtime/trend-vocabulary.js';
import { termKey, type VocabularySnapshot } from '../../jobs/src/vocabulary.js';
import { DatabaseSync } from 'node:sqlite';
import { asciiCaseFold } from '../../shared/ascii-case.js';
import type { TrendAnalysis, TrendProgress, TrendWindow } from '../../shared/keyword-trends.js';
import { taipeiDate } from './reports/normalize.js';
import { trendWindows } from '../../shared/trend-settings.js';
import { groupDefinitions } from './reports/group-definitions.js';
import { dateFilter } from './reports/query.js';

const hour = 3600000;
export const shiftDay = (day: string, offset: number) =>
    new Date(Date.parse(day) + offset * 86400000).toISOString().slice(0, 10);
export type Bucket = { kind: TrendWindow['kind']; group: string; day: string };
export type Claim = Bucket & { id: string; lease: number };
type Source = TrendAnalysis['sources'][number];
type Counts = [views: number, videos: number, score: number];
export interface DailyTrend {
    source: Source;
    observed: boolean[];
    unknown: number[];
    values: Map<string, (Counts | null)[]>;
}
type Day = { id: string; day: string; state: string; published: number; expires: number; retry: number };
const bucketId = ({ kind, group, day }: Bucket) => [kind, group, day].join('/');
export function validWindow(w: TrendWindow) {
    return (
        (w.kind === 'live' || w.kind === 'video') &&
        typeof w.group === 'string' &&
        Object.hasOwn(groupDefinitions, w.group) &&
        dateFilter(w.from) &&
        dateFilter(w.to) &&
        w.from >= '2005-01-01' &&
        w.from <= w.to &&
        (w.window===undefined || trendWindows.some(n=>String(n)===w.window)) &&
        w.to <= shiftDay(w.from, w.window===undefined?30:89)
    );
}
function buckets(w: TrendWindow) {
    const result: Bucket[] = [];
    const window = trendWindows.find(n => String(n) === (w.window ?? '7'));
    if (!window) throw new RangeError('Invalid trend window');
    const first = shiftDay(w.from, 1-window);
    for (let day = w.to; day >= first; day = shiftDay(day, -1))
        result.push({ kind: w.kind, group: w.group, day });
    return result;
}

// Local WAL on one host. Only the worker reads the report database. A GET never
// creates work. Old results remain visible until their replacement commits.
export class TrendStore {
    private db: DatabaseSync;
    constructor(readonly path: string) {
        this.db = new DatabaseSync(path);
        this.db
            .exec(`PRAGMA busy_timeout=250; PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA max_page_count=524288;
      CREATE TABLE IF NOT EXISTS days(id TEXT PRIMARY KEY, kind TEXT, category TEXT, day TEXT, state TEXT,
        queued INTEGER, lease INTEGER DEFAULT 0, retry INTEGER DEFAULT 0, published INTEGER DEFAULT 0,
        expires INTEGER DEFAULT 0, info TEXT);
      CREATE TABLE IF NOT EXISTS terms(id TEXT, term TEXT, payload TEXT, PRIMARY KEY(id,term)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS vocabulary(version TEXT, term TEXT, PRIMARY KEY(version,term)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS catalog(id INTEGER PRIMARY KEY, metadata TEXT, provenance TEXT, active TEXT);
      CREATE TABLE IF NOT EXISTS labels(term TEXT PRIMARY KEY, folded TEXT, articles INTEGER, payload TEXT) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS by_articles ON labels(articles DESC,term);
      CREATE TABLE IF NOT EXISTS publication(id INTEGER PRIMARY KEY,version TEXT,slot INTEGER,revision TEXT,windows TEXT,pools TEXT,excluded TEXT);
      CREATE TABLE IF NOT EXISTS ranking_history(since TEXT,until TEXT,provenance TEXT,tags TEXT,bytes INTEGER,
        PRIMARY KEY(since,until)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS review_keys(term_key TEXT PRIMARY KEY,term TEXT,alias TEXT) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS review_alias ON review_keys(alias);
      CREATE TABLE IF NOT EXISTS requests(actor TEXT, at INTEGER);
      CREATE TABLE IF NOT EXISTS worker(id INTEGER PRIMARY KEY, heartbeat INTEGER);`);
    }
    activeLabels(): ActiveLabels | undefined {
        const row = this.db.prepare('SELECT active FROM catalog WHERE id=1').get();
        if (row) return JSON.parse(String(row.active));
    }
    catalogVersion() {
        const row = this.db.prepare("SELECT json_extract(metadata,'$.id') version FROM catalog WHERE id=1").get();
        return row ? String(row.version) : undefined;
    }
    private lookup?: { id:string; prefixes:Map<string,string[]> };
    // For archival reads cache only label prefixes. The normal matcher receives
    // every possible literal match, including overlaps and ASCII case aliases.
    vocabularyForText(title:string, description:string) {
        return this.transaction(()=>{
            const row=this.db.prepare('SELECT metadata FROM catalog WHERE id=1').get();
            if(!row) return;
            const snapshot=JSON.parse(String(row.metadata)) as VocabularySnapshot;
            if(this.lookup?.id!==snapshot.id) {
                const prefixes=new Map<string,string[]>();
                for(const row of this.db.prepare('SELECT term FROM labels').iterate()) {
                    const label=String(row.term), prefix=asciiCaseFold(label.slice(0,2));
                    const bucket=prefixes.get(prefix)??[];
                    bucket.push(label);
                    prefixes.set(prefix,bucket);
                }
                this.lookup={id:snapshot.id,prefixes};
            }
            const possible=new Set<string>();
            for(const value of [title,description]) {
                const text=asciiCaseFold(value);
                for(let i=0;i<text.length;i++) {
                    possible.add(text[i]);
                    possible.add(text.slice(i,i+2));
                }
            }
            snapshot.terms=[];
            for(const key of possible) for(const term of this.lookup.prefixes.get(key)??[])
                snapshot.terms.push({term,key:termKey(term),articleCount:0,media:[],provenance:'upstream-article-tag-origin-unspecified'});
            return snapshot;
        },false);
    }
    currentVocabulary(): VocabularySnapshot | undefined {
        return this.transaction(() => {
            const row = this.db.prepare('SELECT metadata FROM catalog WHERE id=1').get();
            if (!row) return;
            const terms = this.db.prepare('SELECT payload FROM labels').all().map(r => JSON.parse(String(r.payload)));
            return { ...JSON.parse(String(row.metadata)), terms };
        }, false);
    }
    catalogPage(q: string, limit: number, offset: number) {
        return this.transaction(() => {
            const row = this.db.prepare('SELECT metadata,provenance FROM catalog WHERE id=1').get();
            if (!row) return;
            const search = q.toLowerCase();
            const total = Number(this.db.prepare('SELECT count(*) n FROM labels WHERE instr(folded,?)').get(search)?.n);
            const rows = this.db.prepare('SELECT payload FROM labels WHERE instr(folded,?) ORDER BY articles DESC,term LIMIT ? OFFSET ?')
                .all(search,limit,offset).map(r => JSON.parse(String(r.payload)));
            const metadata = JSON.parse(String(row.metadata)) as VocabularySnapshot;
            return { version:metadata.id, publishedAt:metadata.publishedAt, trendSources:JSON.parse(String(row.provenance)), rows,total,limit,offset };
        }, false);
    }
    currentCandidate(){
        return this.transaction(()=>{
            const row=this.db.prepare('SELECT metadata,provenance,active FROM catalog WHERE id=1').get();
            if(!row)return;
            const terms=this.db.prepare('SELECT payload FROM labels').all().map(r=>JSON.parse(String(r.payload)));
            const snapshot:VocabularySnapshot={...JSON.parse(String(row.metadata)),terms};
            return {active:JSON.parse(String(row.active)) as ActiveLabels,candidate:{snapshot,provenance:JSON.parse(String(row.provenance))}};
        },false);
    }
    publication(){
        const row=this.db.prepare('SELECT version,slot,revision FROM publication WHERE id=1').get();
        return row?{version:String(row.version),slot:Number(row.slot),revision:String(row.revision)}:undefined;
    }
    videoPath(slot=this.publication()?.slot){
        return slot===undefined?this.path:this.path+'.slot'+slot;
    }
    publishedRanking():KeywordWindows|undefined {
        const row=this.db.prepare('SELECT windows FROM publication WHERE id=1').get();
        return row?JSON.parse(String(row.windows)):undefined;
    }
    private inputs?:{revision:string;pools:Pools;excluded:string[]};
    rankingInputs():Pick<Publication,'pools'|'excluded'>|undefined {
        const current=this.publication();
        if(!current)return;
        if(this.inputs?.revision===current.revision)return this.inputs;
        const row=this.db.prepare('SELECT revision,pools,excluded FROM publication WHERE id=1').get()!;
        this.inputs={revision:String(row.revision),pools:JSON.parse(String(row.pools)),excluded:JSON.parse(String(row.excluded))};
        return this.inputs;
    }
    // Historical eligibility belongs to the exact published half-open window.
    // Never substitute the latest pool, or persist an arbitrary GET as a publication.
    publishedTags(window:{since:string;until:string}):string[]|undefined{
        const row=this.db.prepare('SELECT tags FROM ranking_history WHERE since=? AND until=?')
            .get(window.since,window.until);
        return row?JSON.parse(String(row.tags)):undefined;
    }
    private archiveRanking(next:Pools){
        const previous=this.db.prepare('SELECT pools FROM publication WHERE id=1').get();
        if(!previous)return;
        const pools=JSON.parse(String(previous.pools)) as Pools;
        const save=this.db.prepare('INSERT OR REPLACE INTO ranking_history VALUES(?,?,?,?,?)');
        for(const {entries,provenance} of Object.values(pools)){
            const {since,until}=provenance.window;
            const tags=JSON.stringify(entries.map(e=>e.tag)),meta=JSON.stringify(provenance);
            save.run(since,until,meta,tags,Buffer.byteLength(tags)+Buffer.byteLength(meta));
        }
        // Only the last 15 days can intersect the rolling video index.
        // Bound the payload separately even if upstream labels grow.
        const oldest=new Date(Date.parse(next.today.provenance.window.until)-15*86400000).toISOString();
        this.db.prepare(`DELETE FROM ranking_history WHERE until<=? OR (since,until) IN (
            SELECT since,until FROM (SELECT since,until,SUM(bytes) OVER (ORDER BY until DESC,since DESC) AS used
                FROM ranking_history) WHERE used>134217728)`).run(oldest);
    }
    reviewTerm(version:string,key:string){
        const r=this.db.prepare(`SELECT l.payload FROM review_keys k JOIN labels l ON l.term=k.term
            JOIN publication p ON p.id=1 WHERE p.version=? AND k.term_key=?`).get(version,key);
        return r?JSON.parse(String(r.payload)) as VocabularySnapshot['terms'][number]:undefined;
    }
    aliases(keyword:string){
        return this.db.prepare('SELECT term_key,term FROM review_keys WHERE alias=?').all(asciiCaseFold(keyword))
            .map(r=>({key:String(r.term_key),term:String(r.term)}));
    }
    installVocabulary(active: ActiveLabels, {snapshot,provenance}: ReturnType<typeof trendVocabulary>,publication?:Publication) {
        return this.transaction(() => {
            const old = this.db.prepare('SELECT metadata,provenance FROM catalog WHERE id=1').get();
            if (old && JSON.parse(String(old.provenance)).generatedAt > active.generatedAt)
                throw Error('Refusing stale active vocabulary');
            const changed=!old||JSON.parse(String(old.metadata)).id!==snapshot.id;
            if(!publication && this.publication())throw Error('Incomplete publication');
            if (changed) {
                const { terms, ...metadata } = snapshot;
                this.db.prepare('INSERT OR REPLACE INTO catalog VALUES(1,?,?,?)')
                    .run(JSON.stringify(metadata), JSON.stringify(provenance), JSON.stringify(active));
                this.db.exec('DELETE FROM labels');
                const add = this.db.prepare('INSERT INTO labels VALUES(?,?,?,?)');
                for (const t of terms) add.run(t.term,t.term.toLowerCase(),t.articleCount,JSON.stringify(t));
                this.db.exec("UPDATE days SET expires=0 WHERE published>0");
            }
            if(publication){
                const {slot,revision,windows,pools,excluded}=publication;
                if(![0,1].includes(slot)||[windows.keywordToday,windows.keywords].some(w=>w.version!==snapshot.id||w.status!=='synchronized'))
                    throw Error('Inconsistent publication');
                if(changed||!this.publication()){
                    this.db.exec('DELETE FROM review_keys');
                    const add=this.db.prepare('INSERT INTO review_keys VALUES(?,?,?)');
                    for(const t of snapshot.terms)add.run(t.key,t.term,asciiCaseFold(t.term));
                }
                this.archiveRanking(pools);
                this.db.prepare('INSERT OR REPLACE INTO publication VALUES(1,?,?,?,?,?,?)')
                    .run(snapshot.id,slot,revision,JSON.stringify(windows),JSON.stringify(pools),JSON.stringify(excluded));
            }
            return changed;
        });
    }
    // Feed a few automatic jobs at a time so a refresh cannot occupy the reader queue.
    warm(now: number, upgradeHistory = true) {
        const today = taipeiDate(new Date(now));
        return this.transaction(() => {
            if (this.db.prepare("SELECT 1 FROM days WHERE state IN ('queued','running')").get()) return 0;
            const read = this.db.prepare('SELECT state,expires,retry FROM days WHERE id=?');
            const add = this.db.prepare(`INSERT INTO days(id,kind,category,day,state,queued) VALUES(?,?,?,?,'queued',?)
                ON CONFLICT(id) DO UPDATE SET state='queued',queued=excluded.queued`);
            let added = 0;
            for (const kind of ['live','video'] as const) {
                const groups = kind === 'live' ? Object.keys(groupDefinitions) : ['position','two_all'];
                for (const group of groups) {
                    const from = shiftDay(today,kind === 'live' ? -20 : -6);
                    for (const b of buckets({kind,group,from,to:today})) {
                        const id = bucketId(b), row = read.get(id);
                        if (row && (Number(row.expires)>now || Number(row.retry)>now)) continue;
                        add.run(id,kind,group,b.day,now);
                        if (++added === 12) return added;
                    }
                }
            }
            // Upgrade previously requested history once, without keeping it alive forever.
            if (!upgradeHistory) return added;
            const old = this.db.prepare(`SELECT id FROM days WHERE published>0 AND retry<=?
                AND json_extract(info,'$.source.coverage') <> 'trend-vocabulary'
                ORDER BY day DESC LIMIT ?`).all(now,12-added);
            const queue = this.db.prepare("UPDATE days SET state='queued',queued=? WHERE id=?");
            for (const row of old) queue.run(now,row.id);
            return added + old.length;
        });
    }
    close() {
        this.db.close();
    }
    private transaction<T>(run: () => T, write = true): T {
        this.db.exec(write ? 'BEGIN IMMEDIATE' : 'BEGIN');
        try {
            const result = run();
            this.db.exec('COMMIT');
            return result;
        } catch (error) {
            if (this.db.isTransaction) this.db.exec('ROLLBACK');
            throw error;
        }
    }
    private days(w: TrendWindow) {
        const read = this.db.prepare('SELECT * FROM days WHERE id=?');
        return buckets(w).map((b) => read.get(bucketId(b)) as (Day & { info: string }) | undefined);
    }
    status(w: TrendWindow, now: number): TrendProgress {
        const days = this.days(w);
        const completed = days.filter((d) => d && d.expires > now).length;
        const requested = days.every(
            (d) => d && (d.expires > now || d.state === 'queued' || d.state === 'running' || d.state === 'failed'),
        );
        const heartbeat = Number(this.db.prepare('SELECT heartbeat FROM worker WHERE id=1').get()?.heartbeat ?? 0);
        const today = taipeiDate(new Date(now));
        const state =
            completed === days.length
                ? 'ready'
                : w.to > today || w.from < shiftDay(today, -364)
                  ? 'limited'
                  : heartbeat < now - 120000
                    ? 'offline'
                    : !requested
                      ? 'idle'
                      : days.some((d) => d?.state === 'queued' || d?.state === 'running')
                        ? 'running'
                        : days.some((d) => d?.state === 'failed')
                          ? 'failed'
                          : 'idle';
        return { state, completed, total: days.length, revision: Math.max(...days.map((d) => d?.published ?? 0)) };
    }
    enqueue(w: TrendWindow, actor: string | null, now: number) {
        if (!validWindow(w)) throw new Error('Invalid trend window');
        return this.transaction(() => {
            const state = this.status(w, now).state;
            if (state === 'limited' || state === 'offline') return state;
            const days = this.days(w);
            const pending = buckets(w).filter((_, i) => {
                const d = days[i];
                return !d || (d.expires <= now && d.retry <= now && d.state !== 'queued' && d.state !== 'running');
            });
            if (!pending.length) return 'shared';
            if (actor !== null) {
                const count = Number(
                    this.db.prepare("SELECT count(*) n FROM days WHERE state IN ('queued','running')").get()?.n,
                );
                const requests = Number(
                    this.db.prepare('SELECT count(*) n FROM requests WHERE actor=? AND at>?').get(actor, now - hour)?.n,
                );
                if (requests >= 3 || count + pending.length > 120) return 'quota';
                this.db.prepare('INSERT INTO requests VALUES(?,?)').run(actor, now);
            }
            const add = this.db.prepare(`INSERT INTO days(id,kind,category,day,state,queued) VALUES(?,?,?,?,'queued',?)
        ON CONFLICT(id) DO UPDATE SET state='queued',queued=excluded.queued`);
            for (const b of pending) add.run(bucketId(b), b.kind, b.group, b.day, now);
            return 'queued';
        });
    }
    claim(now: number): Claim | undefined {
        return this.transaction(() => {
            this.db.prepare('INSERT OR REPLACE INTO worker VALUES(1,?)').run(now);
            if (this.db.prepare("SELECT 1 FROM days WHERE state='running' AND lease>?").get(now - 120000)) return;
            // A deterministic crash must not keep the oldest bucket at the front forever.
            this.db.prepare("UPDATE days SET state='failed',retry=? WHERE state='running' AND lease<=?")
                .run(now + 300000, now - 120000);
            const row = this.db
                .prepare(
                    `UPDATE days SET state='running',lease=? WHERE id=(
        SELECT id FROM days WHERE state='queued' ORDER BY queued,rowid LIMIT 1)
        RETURNING id,kind,category AS "group",day,lease`,
                )
                .get(now);
            return row as Claim | undefined;
        });
    }
    fail(c: Claim, now: number) {
        this.db
            .prepare("UPDATE days SET state='failed',retry=? WHERE id=? AND lease=? AND state='running'")
            .run(now + 300000, c.id, c.lease);
    }
    publish(c: Claim, result: DailyTrend, terms: string[], now: number) {
        this.transaction(() => {
            const { values, ...info } = result;
            const today = taipeiDate(new Date(now));
            const midnight = Date.parse(today + 'T00:00:00+08:00');
            const ttl =
                c.day === today
                    ? Math.min(hour, midnight + 24 * hour - now)
                    : c.day >= shiftDay(today, -2)
                      ? 6 * hour
                      : 48 * hour;
            const changed = this.db
                .prepare(
                    `UPDATE days SET state='ready',published=?,expires=?,info=?,retry=0
        WHERE id=? AND lease=? AND state='running'`,
                )
                .run(now, now + ttl, JSON.stringify(info), c.id, c.lease);
            if (!changed.changes) throw new Error('Lost trend lease');
            if (!this.db.prepare('SELECT 1 FROM vocabulary WHERE version=? LIMIT 1').get(info.source.version)) {
                const add = this.db.prepare('INSERT OR IGNORE INTO vocabulary VALUES(?,?)');
                for (const term of terms) add.run(info.source.version, asciiCaseFold(term));
            }
            this.db.prepare('DELETE FROM terms WHERE id=?').run(c.id);
            const insert = this.db.prepare('INSERT INTO terms VALUES(?,?,?)');
            for (const [term, value] of values) insert.run(c.id, asciiCaseFold(term), JSON.stringify(value));
        });
    }
    prune(now: number) {
        this.transaction(() => {
            this.db.prepare('DELETE FROM requests WHERE at<=?').run(now - hour);
            const old = this.db
                .prepare("SELECT id FROM days WHERE state IN ('ready','failed') AND max(published,queued)<? LIMIT 10")
                .all(now - 7 * 24 * hour);
            for (const { id } of old) {
                this.db.prepare('DELETE FROM terms WHERE id=?').run(id);
                this.db.prepare('DELETE FROM days WHERE id=?').run(id);
            }
            this.db.exec(
                    "DELETE FROM vocabulary WHERE version IN (SELECT DISTINCT version FROM vocabulary EXCEPT SELECT json_extract(info,'$.source.version') FROM days WHERE info IS NOT NULL)",
                );
        });
    }
    read(w: TrendWindow, term: string, metric: string) {
        return this.transaction(() => {
            const sources = new Map<string, Source>(),
                keyword = asciiCaseFold(term);
            const analysis: TrendAnalysis = { ...w, revision: 0, sources: [], unknownTerm: false };
            const groups = groupDefinitions[w.group]!.groups.map(() => ({
                days: new Map<string, number>(),
                unknownViews: 0,
            }));
            const known = this.db.prepare('SELECT 1 FROM vocabulary WHERE version=? AND term=?');
            const lookup = this.db.prepare('SELECT payload FROM terms WHERE id=? AND term=?');
            const days = this.days(w);
            if (days.some((d) => !d?.published)) return { analysis, groups };
            for (const d of days) {
                if (!d?.published) continue;
                analysis.revision = Math.max(analysis.revision, d.published);
                const { source, observed, unknown } = JSON.parse(d.info) as DailyTrend;
                sources.set(source.version, source);
                if (!known.get(source.version, keyword)) {
                    analysis.unknownTerm = true;
                    continue;
                }
                const row = lookup.get(d.id, keyword);
                const values = row ? (JSON.parse(String(row.payload)) as (Counts | null)[]) : [];
                groups.forEach((g, i) => {
                    if (!observed[i]) return;
                    g.days.set(d.day, values[i]?.[metric === 'tags_views' ? 0 : metric === 'tags_video' ? 1 : 2] ?? 0);
                    g.unknownViews += unknown[i] ?? 0;
                });
            }
            analysis.sources = [...sources.values()];
            return { analysis, groups };
        }, false);
    }
}
