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
    constructor(path: string) {
        this.db = new DatabaseSync(path);
        this.db
            .exec(`PRAGMA busy_timeout=250; PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA max_page_count=524288;
      CREATE TABLE IF NOT EXISTS days(id TEXT PRIMARY KEY, kind TEXT, category TEXT, day TEXT, state TEXT,
        queued INTEGER, lease INTEGER DEFAULT 0, retry INTEGER DEFAULT 0, published INTEGER DEFAULT 0,
        expires INTEGER DEFAULT 0, info TEXT);
      CREATE TABLE IF NOT EXISTS terms(id TEXT, term TEXT, payload TEXT, PRIMARY KEY(id,term)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS vocabulary(version TEXT, term TEXT, PRIMARY KEY(version,term)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS requests(actor TEXT, at INTEGER);
      CREATE TABLE IF NOT EXISTS worker(id INTEGER PRIMARY KEY, heartbeat INTEGER);`);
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
            if (old.length)
                this.db.exec(
                    "DELETE FROM vocabulary WHERE version NOT IN (SELECT DISTINCT json_extract(info,'$.source.version') FROM days WHERE info IS NOT NULL)",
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
