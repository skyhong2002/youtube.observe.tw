import { DatabaseSync } from 'node:sqlite';
import type { Connection, RowDataPacket } from 'mysql2/promise';
import type { VocabularySnapshot } from '../jobs/src/vocabulary.js';
import { asciiCaseFold } from '../shared/ascii-case.js';
import { MATCH_RULE } from '../shared/youtube-match-policy.js';
import { canonicalVideoThumbnail } from '../shared/media-assets.js';
import { taipeiSql, timestamp } from '../api/src/reports/normalize.js';
import { channelHeat, keywordDisplayMap, rankKeywordWindows, KEYWORD_RANKING_METHOD,
    KEYWORD_RISE_METHOD, KEYWORD_COMPARISON_MIN_COVERAGE } from '../api/src/reports/home-keyword-ranking.js';
import type { KeywordWindows } from '../api/src/reports/home-exploration.js';
import type { RankedPool } from '../api/src/reports/tag-ranked-pool.js';
import type { HomeKeywordSummary } from '../api/src/contracts.js';
import {indexFile,type IndexMeta} from '../api/src/video-index.js';

export type Pools=Record<'week'|'today',RankedPool>;
export async function exclusions(db:Connection){
    const [rows]=await db.query<RowDataPacket[]>(`SELECT term_key,JSON_UNQUOTE(JSON_EXTRACT(state_json,'$.decision')) decision
        FROM ts_keyword_reviews WHERE context='youtube-ranking-display' AND status='approved'
        ORDER BY updated_at,created_at,id LIMIT 20001`);
    if(rows.length>20000)throw Error('Review limit');
    const last=new Map(rows.map(r=>[String(r.term_key),r.decision]));
    return [...last].filter(([,d])=>d==='exclude').map(([key])=>key).sort();
}

type Item={pk:number;channel:number;published:string;views:number|null;title:number};
type Bucket={n:number;t:number;m:number;v:number;channels:Map<number,[number,number]>;best?:Item};
const empty=():Bucket=>({n:0,t:0,m:0,v:0,channels:new Map()});
function add(b:Bucket,r:Item){
    const c=b.channels.get(r.channel)??[0,0];
    c[0]+=r.title;c[1]+=1-r.title;b.channels.set(r.channel,c);
    b.n++;b.t+=r.title;
    if(r.views!==null){b.m++;b.v+=r.views;}
    const p=b.best;
    if(!p||r.title>p.title||r.title===p.title&&(r.published>p.published||
        r.published===p.published&&r.pk>p.pk))b.best=r;
}
function heat(b:Bucket){
    let score=0;
    for(const [titles,descriptions] of b.channels.values())score+=channelHeat(titles,descriptions);
    return score;
}

// The serving index contains one record per ASCII alias group and source PK.
// Accumulate a full window per channel before applying diminishing returns.
export function rankIndex(db:DatabaseSync,meta:IndexMeta,snapshot:VocabularySnapshot,pools:Pools,excluded:string[]):KeywordWindows {
    if(meta.version!==snapshot.id||meta.rule!==MATCH_RULE)throw Error('Index mismatch');
    const lookup=db.prepare(`SELECT v.pk,v.channel,v.published,v.views,t.title
        FROM terms t JOIN videos v ON t.pk=v.pk WHERE t.term=? AND v.published>=? AND v.published<?`);
    const rep=db.prepare('SELECT id,channel,name,youtube FROM videos WHERE pk=?');
    const weekStart=taipeiSql(new Date(pools.week.provenance.window.since));
    const matched=new Set<string>();
    for(const r of db.prepare('SELECT DISTINCT term FROM terms').iterate())matched.add(String(r.term));
    const labels=snapshot.terms.filter(t=>matched.has(asciiCaseFold(t.term))).map(t=>({term_key:t.key,term:t.term}));
    const blocked=new Set(excluded);
    const days=Array.from({length:7},(_,i)=>({date:taipeiSql(new Date(Date.parse(pools.week.provenance.window.since)+i*86400000)).slice(0,10),complete:true}));
    function summary(period:'week'|'today'):HomeKeywordSummary {
        const {provenance,entries}=pools[period];
        const start=Date.parse(provenance.window.since),stop=Date.parse(provenance.window.until);
        const from=taipeiSql(new Date(start)),until=taipeiSql(new Date(stop)),prior=taipeiSql(new Date(2*start-stop));
        if(!entries.length||!(start<stop)||prior<meta.from||until>meta.until)throw Error('Incomplete ranking period');
        const eligible=new Set(entries.map(t=>t.tag));
        const display=keywordDisplayMap(labels,eligible,blocked);
        const records=[];
        const best=new Map<string,number>();
        for(const [folded,group] of display.groups){
            const current=empty(),previous=empty();
            for(const raw of lookup.iterate(folded,prior,until)){
                const row=raw as unknown as Item;
                add(row.published<from?previous:current,row);
            }
            for(const b of [current,previous]){
                if(!b.n)continue;
                records.push({g:group.key,window_key:b===current?period:'prior-'+period,n:b.n,t:b.t,m:b.m,v:b.v,
                    channel_count:b.channels.size,heat_score:heat(b)});
                if(b===current)best.set(group.key,b.best!.pk);
            }
        }
        const rows=rankKeywordWindows(records,display,days,{today:true,week:true},{week:eligible,today:eligible})[period];
        for(const row of rows){
            const byDay=new Map<string,Bucket>();
            for(const r of lookup.iterate(asciiCaseFold(row.term),weekStart,until)){
                const key=String(r.published).slice(0,10),b=byDay.get(key)??empty();
                add(b,r as unknown as Item);byDay.set(key,b);
            }
            for(const d of row.trend)d.heat=heat(byDay.get(d.date)??empty());
            const r=rep.get(best.get(row.key)!)!;
            row.representativeVideoId=String(r.id);row.thumbnail=canonicalVideoThumbnail(String(r.id));
            const name=String(r.name||'頻道名稱待補'),youtubeId=String(r.youtube||'');
            row.channel={id:Number(r.channel),name,title:name,youtubeId,youtubeUrl:'https://www.youtube.com/channel/'+encodeURIComponent(youtubeId),thumbnail:null,avatar:null};
        }
        function coverage(lo:string,hi:string){
            const n=Number(db.prepare('SELECT count(*) n FROM videos WHERE published>=? AND published<?').get(lo,hi)!.n);
            return {sourceVideos:n,freshVideos:n,unprocessedVideos:0,staleVideos:0};
        }
        const counts=coverage(from,until),previous=coverage(prior,from);
        if(!counts.sourceVideos||!previous.sourceVideos)throw Error('Missing source period');
        return {source:snapshot.source,version:meta.version,ruleVersion:MATCH_RULE,from:timestamp(from)!,
            to:new Date(stop-1000).toISOString(),updatedAt:meta.matchedAt,...counts,reason:null,status:'synchronized',
            vocabularyCoverage:'trend-vocabulary',vocabularyWindow:null,metric:'current-cumulative-views-of-window-published-videos',
            rankingMethod:KEYWORD_RANKING_METHOD,riseMethod:KEYWORD_RISE_METHOD,exclusions:display.exclusions,rows,
            rankingPool:{status:'available',provenance,comparisonBasis:'current-eligible-terms'},
            comparison:{from:timestamp(prior)!,to:new Date(start-1000).toISOString(),complete:true,
                minCoverage:KEYWORD_COMPARISON_MIN_COVERAGE,...previous}};
    }
    return {keywordToday:summary('today'),keywords:summary('week')};
}
export function computeRanking(path:string,snapshot:VocabularySnapshot,pools:Pools,excluded:string[]){
    const db=new DatabaseSync(indexFile(path),{readOnly:true});
    try{return rankIndex(db,db.prepare('SELECT * FROM metadata').get() as unknown as IndexMeta,snapshot,pools,excluded);}
    finally{db.close();}
}
