import type { RecentCandidates } from '../video-index.js';
import {sql} from 'drizzle-orm';
import type {KeywordIdentity} from './keyword-alias.js';
export function keywordIdentityPredicate(identities:KeywordIdentity[]){return identities.length?sql`(${sql.join(identities.map(({key,term})=>sql`(e.term_key=${key} AND BINARY e.term=BINARY ${term})`),sql` OR `)})`:sql`FALSE`;}


/** Start at the maintained term's indexed evidence range, not the full video
 * publication index. Group without ordering: MariaDB can otherwise walk the
 * entire evidence PK in video_id order for DISTINCT, even for a narrow range.
 * Keep every matching video once across aliases, fields and offsets.
 * Join through the unique (video_id, vocabulary_version) match and its
 * source PK. Check the exact bytes on both sides of each lookup. */
export function keywordCandidateSource(version:string,identities:KeywordIdentity[],rule:string,orderBySource=false,recent?:RecentCandidates){
    const matches=sql`FROM (SELECT e.video_id FROM ts_video_tag_evidence e WHERE e.vocabulary_version=${version} AND e.rule_version=${rule} AND ${keywordIdentityPredicate(identities)} GROUP BY e.video_id ORDER BY NULL) keyword_candidates
        STRAIGHT_JOIN ts_video_tag_matches m ON m.video_id=keyword_candidates.video_id AND BINARY m.video_id=BINARY keyword_candidates.video_id AND m.vocabulary_version=${version}`;
    if(recent?.ranked){
        // SQLite already applied the exact half-open bounds. Still require
        // the current PK, ID, owner, digest and newest-row checks.
        return sql`FROM JSON_TABLE(${JSON.stringify(recent.candidates)},'$[*]' COLUMNS(
            source_pk BIGINT PATH '$[0]',video_id VARCHAR(11) CHARACTER SET ascii PATH '$[1]',
            source_text_sha256 VARCHAR(64) CHARACTER SET ascii PATH '$[2]',channel_id BIGINT PATH '$[3]',
            published DATETIME PATH '$[4]'
        )) m STRAIGHT_JOIN urt_video v ON v.pk=m.source_pk AND BINARY v.videoId=BINARY m.video_id AND v.u_id=m.channel_id
        LEFT JOIN urt_count n ON n.u_id=v.u_id`;
    }
    if (recent) {
        // Keep the archive outside the rolling window. An indexed row with edited
        // text must fail the outer digest check, never fall through to old evidence.
        const archive=identities.length ? sql`UNION ALL
            SELECT m.source_pk,m.video_id,m.source_text_sha256,NULL AS channel_id
            ${matches} WHERE m.rule_version=${rule}` : sql``;
        return sql`FROM (
            SELECT j.source_pk,j.video_id,j.source_text_sha256,j.channel_id
            FROM JSON_TABLE(${JSON.stringify(recent.candidates)},'$[*]' COLUMNS(
              source_pk BIGINT PATH '$[0]',video_id VARCHAR(11) CHARACTER SET ascii PATH '$[1]',
              source_text_sha256 VARCHAR(64) CHARACTER SET ascii PATH '$[2]',channel_id BIGINT PATH '$[3]'
            )) j ${archive}
        ) m STRAIGHT_JOIN urt_video v ON v.pk=m.source_pk AND BINARY v.videoId=BINARY m.video_id
            AND ((m.channel_id=v.u_id AND v.publishedAt>=${recent.from} AND v.publishedAt<${recent.until})
              OR (m.channel_id IS NULL AND (v.publishedAt IS NULL OR v.publishedAt<${recent.from})))
            LEFT JOIN urt_count n ON n.u_id=v.u_id`;
    }
    // Walk scattered archive rows in source PK order on deep history pages.
    // MariaDB's unsigned maximum LIMIT prevents derived merging without
    // cutting off any matches. The outer page still orders by publication.
    const source=orderBySource ? sql`FROM (
        SELECT m.video_id,m.source_pk,m.rule_version,m.source_text_sha256 ${matches}
        ORDER BY m.source_pk LIMIT 18446744073709551615
    ) m` : matches;
    return sql`${source}
        STRAIGHT_JOIN urt_video v ON v.pk=m.source_pk AND BINARY v.videoId=BINARY m.video_id
        LEFT JOIN urt_count n ON n.u_id=v.u_id`;
}
/** A match marker for an older duplicate must never resurrect an obsolete video. */
export const newerKeywordVideo=sql`newer.videoId=v.videoId AND BINARY newer.videoId=BINARY v.videoId AND newer.pk>v.pk`;
export function latestKeywordVideo(){
    return sql`NOT EXISTS (SELECT 1 FROM urt_video newer WHERE ${newerKeywordVideo})`;
}
