import { createHash } from 'node:crypto';
import type { HttpSnapshotSource, ExportManifest } from '../jobs/src/snapshot-client.js';
import { SOURCE, termKey, type VocabularySnapshot, type VocabularyTerm } from '../jobs/src/vocabulary.js';
import { assertVocabularyBudget } from '../jobs/src/vocabulary-budget.js';
import { MATCH_RULE } from '../shared/youtube-match-policy.js';
import type { RankedPool } from '../api/src/reports/tag-ranked-pool.js';

export interface ActiveLabels {
    id: string;
    generatedAt: string;
    checksum: string;
    labels: [string, number][];
}

// Every page is verified by HttpSnapshotSource against the pinned manifest.
// Retain only exact labels and counts. Normalizing the title would invalidate offsets.
export async function activeLabels(source: Pick<HttpSnapshotSource,'activePage'>, manifest: ExportManifest): Promise<ActiveLabels> {
    const { active } = manifest;
    if (!active || !active.total || active.total > 100000 || active.pages.length > 200)
        throw Error('Invalid active vocabulary size');
    const digest = createHash('sha256');
    const labels = new Map<string,number>();
    let bytes = 0;
    for (let i = 0; i < active.pages.length; i++) {
        const page = await source.activePage(manifest,i);
        for (const entry of page.entries) {
            const line = JSON.stringify(entry)+'\n';
            bytes += Buffer.byteLength(line);
            if (bytes > 64*1024*1024 || entry.noise || [...entry.label].length < 2 || labels.has(entry.label))
                throw Error('Invalid active vocabulary entry');
            digest.update(line);
            labels.set(entry.label,entry.articleCount);
        }
    }
    if (labels.size !== active.total || digest.digest('hex') !== active.sha256)
        throw Error('Incomplete active vocabulary');
    return { id: manifest.id, generatedAt: manifest.generatedAt, checksum: active.sha256, labels: [...labels] };
}

export function trendVocabulary(base: VocabularySnapshot, active: ActiveLabels, pool: RankedPool, now: Date) {
    if (!pool.entries.length || !base.terms.length) throw Error('Empty vocabulary source');
    const terms = new Map<string,VocabularyTerm & { countSource: "active" | "news" | "evidence" }>();
    for (const t of base.terms) terms.set(t.term,{...t,countSource:"evidence"});
    const add = (term:string, articleCount:number, media:string[], countSource:"active"|"news") => terms.set(term, {
        term, key:termKey(term), articleCount, media, countSource, provenance:'upstream-article-tag-origin-unspecified',
    });
    for (const [term,count] of active.labels) add(term,count,[],"active");
    for (const entry of pool.entries) if (!terms.has(entry.tag)) add(entry.tag,entry.articleCount,Object.keys(entry.media),"news");
    assertVocabularyBudget(terms.values());
    // A new ranking or a change of news counts alone does not invalidate YouTube matches.
    const digest = createHash('sha256').update(JSON.stringify([MATCH_RULE,base.id,active.id,active.checksum]));
    for (const label of [...terms.keys()].sort()) digest.update(JSON.stringify(label)+'\n');
    const id = 'trends-'+digest.digest('hex');
    const snapshot: VocabularySnapshot = {
        id, source: SOURCE, publishedAt: now.toISOString(), matchingRule: MATCH_RULE,
        coverage:'trend-vocabulary', window:null, upstreamSnapshotConsistent:false, terms:[...terms.values()],
    };
    const provenance = { base:base.id, active:active.id, generatedAt:active.generatedAt, checksum:active.checksum,
        news:pool.provenance.snapshotId, newsWindow:pool.provenance.window, newsChecksum:pool.provenance.checksum };
    return { snapshot, provenance };
}
