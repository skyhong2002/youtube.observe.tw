import type {TrendStore} from '../trend-store.js';
import {rematchVideo} from './vocabulary.js';
import {sourceTextFingerprint} from '../../../shared/video-fingerprint.js';
import {asciiCaseFold} from '../../../shared/ascii-case.js';
import {indexedVideo,type IndexMeta,type RecentCandidates} from '../video-index.js';
import {sql} from 'drizzle-orm';
import {DataSourceUnavailable,type Reader,type Row} from '../db/client.js';
import type {VideoRow} from '../contracts.js';
import type {KeywordIdentity} from './keyword-alias.js';
import {keywordIdentityPredicate} from './keyword-candidates.js';
import {videoTextDigest} from './video-digest.js';
/** Supporting snippets are optional and bounded independently from the listing.
 * Recheck current source identity so edits between listing and enrichment cannot
 * attach stale text to an otherwise current video. */
export async function enrichKeywordEvidence(reader:Reader,videos:VideoRow[],version:string,rule:string,identities:KeywordIdentity[]){
 const selected=videos.slice(0,50),ids=selected.map(v=>v.id);if(!ids.length||!identities.length)return;
 try{
 const rows=await reader.rows(sql`SELECT video_id,term,field_name,snippet,start_offset,end_offset,snippet_start FROM (
 SELECT e.video_id,e.term,e.field_name,LEFT(e.snippet,512) AS snippet,e.start_offset,e.end_offset,e.snippet_start,
 ROW_NUMBER() OVER(PARTITION BY e.video_id ORDER BY CASE e.field_name WHEN 'title' THEN 0 ELSE 1 END,e.start_offset,e.term_key) AS evidence_rank
 FROM ts_video_tag_evidence e JOIN ts_video_tag_matches m ON m.video_id=e.video_id AND BINARY m.video_id=BINARY e.video_id AND m.vocabulary_version=e.vocabulary_version
 JOIN urt_video v ON v.pk=m.source_pk AND BINARY v.videoId=BINARY e.video_id
 WHERE e.vocabulary_version=${version} AND e.rule_version=${rule} AND m.rule_version=${rule} AND e.video_id IN (${sql.join(ids.map(id=>sql`${id}`),sql`,`)}) AND ${keywordIdentityPredicate(identities)}
 AND BINARY m.source_text_sha256=BINARY ${videoTextDigest()}
 ) keyword_snippets WHERE evidence_rank<=3 LIMIT 151`,{operation:'keyword-video-snippets'});
 const grouped=boundedKeywordEvidence(rows,new Set(ids));
 for(const video of selected)video.keywordEvidence=grouped.get(video.id)??[];
 }catch(error){if(!(error instanceof DataSourceUnavailable))throw error;}
}
export function boundedKeywordEvidence(rows:Row[],ids:Set<string>){
 const result=new Map<string,NonNullable<VideoRow['keywordEvidence']>>();
 if(rows.length>150)return result;
 for(const row of rows){
  if(typeof row.video_id!=='string'||!ids.has(row.video_id)||typeof row.term!=='string'||!row.term||row.term.length>480||!['title','description','caption'].includes(String(row.field_name))||typeof row.snippet!=='string'||row.snippet.length>512)continue;
  if([row.start_offset,row.end_offset,row.snippet_start].some(v=>v===null||v===undefined))continue;
  const start=Number(row.start_offset),end=Number(row.end_offset),snippetStart=Number(row.snippet_start);
  if(![start,end,snippetStart].every(Number.isSafeInteger)||snippetStart<0||start<snippetStart||end<=start||end>snippetStart+row.snippet.length)continue;
  const entries=result.get(row.video_id)??[];if(entries.length>=3)continue;
  entries.push({term:row.term,field:row.field_name as 'title'|'description'|'caption',snippet:row.snippet,start,end,snippetStart});result.set(row.video_id,entries);
 }
 return result;
}

export async function enrichIndexedEvidence(reader:Reader,rows:Row[],videos:VideoRow[],path:string,meta:IndexMeta,keyword:string,edits?:Edits){
    const selected=new Map<number,VideoRow>(), archive:VideoRow[]=[];
    for(const [i,row] of rows.slice(0,50).entries()){
        const date=String(row.publishedAt);
        if(date>=meta.from && date<meta.until) selected.set(Number(row.pk),videos[i]);
        else archive.push(videos[i]);
    }
    if(!selected.size) return archive;
    try {
        const sources=await reader.rows(sql`SELECT pk,videoId,u_id,title,description FROM urt_video
            WHERE pk IN (${sql.join([...selected.keys()].map(pk=>sql`${pk}`),sql`,`)}) LIMIT 50`,{operation:'keyword-video-snippets'});
        for(const row of sources){
            const pk=Number(row.pk),video=selected.get(pk);
            if(!video || video.id!==row.videoId) continue;
            // The listing shows eight leading units. Clip once at a Unicode boundary.
            const input={pk,videoId:video.id,channelId:Number(row.u_id),title:String(row.title??''),description:String(row.description??'')};
            const edit=edits?.get(pk);
            const evidence=edit&&edit.channel===input.channelId&&edit.digest===sourceTextFingerprint(input.title,input.description)
                ?edit.evidence:indexedVideo(path,input,meta.version,8);
            video.keywordEvidence=evidence?.rows.filter(hit=>asciiCaseFold(hit.term)===asciiCaseFold(keyword))
                .slice(0,3).map(({term,field,start,end,snippet,snippetStart})=>({
                    term,field:field==='title'?'title':'description',start,end,snippet,snippetStart,
                }))??[];
        }
    } catch(error) { if(!(error instanceof DataSourceUnavailable)) throw error; }
    return archive;
}

type Edits=Map<number,{digest:string;channel:number;evidence:NonNullable<Awaited<ReturnType<typeof rematchVideo>>>}>;
/** Recheck a small number of edits between publications. Never include a stale
 * match merely because the video appeared on a previously generated ranking. */
export async function verifyRankedEdits(reader:Reader,trends:TrendStore,recent:RecentCandidates,
    keyword:string,source:import('drizzle-orm').SQL,now:Date){
    const edits:Edits=new Map();
    const rows=await reader.rows(sql`SELECT v.pk,v.videoId,v.u_id,LEFT(v.title,1001) title,
        LEFT(v.description,20001) description ${source}
        WHERE BINARY m.source_text_sha256<>BINARY ${videoTextDigest()} ORDER BY v.pk DESC LIMIT 12`,
        {operation:'keyword-video-snippets'});
    for(const row of rows){
        const pk=Number(row.pk),candidate=recent.candidates.find(c=>c[0]===pk);
        if(!candidate||candidate[1]!==row.videoId||candidate[3]!==Number(row.u_id))continue;
        const video={pk,videoId:candidate[1],channelId:candidate[3],title:String(row.title??''),description:String(row.description??'')};
        if(video.title.length>1000||video.description.length>20000)continue;
        const evidence=await rematchVideo(reader,trends,video,now,8);
        if(evidence?.version!==recent.version||!evidence.rows.some(h=>asciiCaseFold(h.term)===asciiCaseFold(keyword)))continue;
        candidate[2]=sourceTextFingerprint(video.title,video.description);
        edits.set(pk,{digest:candidate[2],channel:video.channelId,evidence});
    }
    return edits;
}
