import { descriptionExclusions,type DescriptionTemplateProfile } from '../../jobs/src/description-templates.js';
import { matchVocabularyWithExclusions } from '../../jobs/src/match.js';
import type { VocabularySnapshot } from '../../jobs/src/vocabulary.js';
import { ReportReadBound } from './reports/cache-weights.js';
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { asciiCaseFold } from '../../shared/ascii-case.js';
import { sourceTextFingerprint } from '../../shared/video-fingerprint.js';
import { MATCH_RULE } from '../../shared/youtube-match-policy.js';
import { termKey, SOURCE } from '../../jobs/src/vocabulary.js';
import type { VideoTagEvidenceData } from './contracts.js';

export type Hit = [field: 'title'|'description', start:number, end:number, term:string];
export interface VideoText { pk:number; videoId:string; channelId:number; title:string; description:string }
export interface IndexMeta { version:string; from:string; until:string; matchedAt:string; videos:number; rule:string }
export interface RecentCandidates extends IndexMeta {
    ranked?: boolean;
    candidates: [number,string,string,number,string?][];
}
export const indexFile = (path:string) => path+'.videos.sqlite';

// Readers pin one immutable file descriptor. A completed replacement can be
// renamed while a request is in flight without mixing rows from two builds.
function read<T>(path:string, load:(db:DatabaseSync,meta:IndexMeta)=>T): T|undefined {
    const file = indexFile(path);
    if (!existsSync(file)) return;
    const db = new DatabaseSync(file,{readOnly:true});
    try {
        const meta = db.prepare('SELECT * FROM metadata').get() as unknown as IndexMeta;
        if (meta?.rule === MATCH_RULE && meta.videos > 0) return load(db,meta);
    } finally { db.close(); }
}

export function renderHits(video:VideoText,hits:Hit[],version:string,matchedAt:string,lead=40):VideoTagEvidenceData {
    return {videoId:video.videoId,version,matchedAt,status:'matched',source:SOURCE,
        rows:hits.map(([field,start,end,term])=>{
            const value=video[field];
            // Offsets use UTF-16. Keep both boundaries between complete code points.
            let snippetStart=Math.max(0,start-lead), snippetEnd=Math.min(value.length,end+40);
            if(snippetStart<start && /[\uDC00-\uDFFF]/.test(value[snippetStart])) snippetStart++;
            if(snippetEnd>end && /[\uD800-\uDBFF]/.test(value[snippetEnd-1])) snippetEnd--;
            return {key:termKey(term),term,field,start,end,text:value.slice(start,end),
                snippet:value.slice(snippetStart,snippetEnd),snippetStart,ruleVersion:MATCH_RULE};
        })};
}

export function indexedVideo(path:string,video:VideoText,version:string,lead=40) {
    return read(path,(db,meta)=>{
        if (meta.version!==version) return;
        const row=db.prepare('SELECT digest,hits FROM videos WHERE pk=? AND id=? AND channel=?')
            .get(video.pk,video.videoId,video.channelId);
        if (row?.digest!==sourceTextFingerprint(video.title,video.description)) return;
        return renderHits(video,JSON.parse(String(row.hits)),meta.version,meta.matchedAt,lead);
    });
}

export function recentCandidates(path:string,keyword:string,lower?:string,upper?:string,ranked=false) {
    return read(path,(db,meta):RecentCandidates|undefined=>{
        if ((upper && upper<=meta.from) || (lower && lower>=meta.until)) return;
        const candidates:RecentCandidates['candidates']=[];
        // Only ranking links pin the publication time. A source may move a
        // scheduled premiere across the rolling cutoff after ranking.
        const rows=ranked
            ? db.prepare(`SELECT v.pk,v.id,v.digest,v.channel,v.published FROM terms t JOIN videos v ON v.pk=t.pk
                WHERE t.term=? AND v.published>=? AND v.published<? LIMIT 80001`).iterate(asciiCaseFold(keyword),lower!,upper!)
            : db.prepare('SELECT v.pk,v.id,v.digest,v.channel FROM terms t JOIN videos v ON v.pk=t.pk WHERE t.term=? LIMIT 80001').iterate(asciiCaseFold(keyword));
        for (const row of rows) {
            if(candidates.length>=80000) throw new ReportReadBound('Video keyword exceeds candidate budget');
            const candidate:RecentCandidates['candidates'][number]=[Number(row.pk),String(row.id),String(row.digest),Number(row.channel)];
            if(ranked)candidate.push(String(row.published));
            candidates.push(candidate);
        }
        return {...meta,candidates,ranked};
    });
}

export function matchVideo(video:VideoText,snapshot:VocabularySnapshot,profile:DescriptionTemplateProfile):Hit[] {
    if (profile.channelId!==video.channelId || profile.ruleVersion!==MATCH_RULE || snapshot.matchingRule!==MATCH_RULE)
        throw Error('Video match context mismatch');
    return matchVocabularyWithExclusions(video,snapshot,descriptionExclusions(video,profile))
        .evidence.map(m=>[m.field,m.start,m.end,m.term]);
}
