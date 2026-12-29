import {sql} from 'drizzle-orm';
import type {KeywordIdentity} from './keyword-alias.js';
export function keywordIdentityPredicate(identities:KeywordIdentity[]){return identities.length?sql`(${sql.join(identities.map(({key,term})=>sql`(e.term_key=${key} AND BINARY e.term=BINARY ${term})`),sql` OR `)})`:sql`FALSE`;}


/** Start at the maintained term's indexed evidence range, not the full video
 * publication index. Group without ordering: MariaDB can otherwise walk the
 * entire evidence PK in video_id order for DISTINCT, even for a narrow range.
 * Keep every matching video once across aliases, fields and offsets.
 * Join through the unique (video_id, vocabulary_version) match and its
 * source PK. Check the exact bytes on both sides of each lookup. */
export function keywordCandidateSource(version:string,identities:KeywordIdentity[],rule:string,orderBySource=false){
    const matches=sql`FROM (SELECT e.video_id FROM ts_video_tag_evidence e WHERE e.vocabulary_version=${version} AND e.rule_version=${rule} AND ${keywordIdentityPredicate(identities)} GROUP BY e.video_id ORDER BY NULL) keyword_candidates
        STRAIGHT_JOIN ts_video_tag_matches m ON m.video_id=keyword_candidates.video_id AND BINARY m.video_id=BINARY keyword_candidates.video_id AND m.vocabulary_version=${version}`;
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
