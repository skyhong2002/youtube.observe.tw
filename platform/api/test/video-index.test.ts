import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {MySqlDialect} from 'drizzle-orm/mysql-core';
import type {Connection} from 'mysql2/promise';
import {it,expect,afterEach} from 'vitest';
import {TrendStore} from '../src/trend-store.js';
import {indexedVideo,recentCandidates,renderHits} from '../src/video-index.js';
import {videoTagEvidence} from '../src/reports/vocabulary.js';
import {reports} from '../src/reports/service.js';
import type {Reader,Row} from '../src/db/client.js';
import type {RankedPool} from '../src/reports/tag-ranked-pool.js';
import {buildVideoIndex} from '../../runtime/video-index.js';
import {trendVocabulary} from '../../runtime/trend-vocabulary.js';
import {termKey,type VocabularySnapshot} from '../../jobs/src/vocabulary.js';

const now=new Date('2027-01-02T09:30:00Z');
const video={pk:99,u_id:1,videoId:'SampleVid01',publishedAt:'2027-01-01 10:00:00',title:'🌐古巴 Cuba 古巴外交部',
    description:'頻道宣傳古巴\n#古巴 #Cuba\nhttps://example.com/古巴\n訪問古巴'};
const samples=Array.from({length:10},(_,i)=>({...video,pk:i+1,videoId:'SampleVid0'+i,description:'頻道宣傳古巴'}));
const input={...video,channelId:video.u_id};
const active={id:'active',generatedAt:now.toISOString(),checksum:'verified',labels:[['古巴',4],['CUBA',2],['古巴外交部',2]] as [string,number][]};
const pool={provenance:{snapshotId:'news'},entries:[{tag:'新詞',articleCount:15,media:{a:12,b:3}}]} as unknown as RankedPool;
const base:VocabularySnapshot={id:'base',source:'https://tag.observe.tw',publishedAt:now.toISOString(),window:null,
    coverage:'observed-article-window',upstreamSnapshotConsistent:false,matchingRule:'youtube-quality-v2',
    terms:[{term:'原詞',key:termKey('原詞'),articleCount:2,media:[],provenance:'upstream-article-tag-origin-unspecified'}]};
const current=trendVocabulary(base,active,pool,now);
const dialect=new MySqlDialect();
const cleanup:(()=>void)[]=[];
afterEach(()=>{for(const fn of cleanup.splice(0))fn();});
async function fixture(){
    const dir=mkdtempSync(join(tmpdir(),'yt-match-')),path=join(dir,'trend.sqlite'),store=new TrendStore(path);
    cleanup.push(()=>{store.close();rmSync(dir,{recursive:true,force:true});});
    store.installVocabulary(active,current);
    const db={query:async(q:string)=>[q.includes('UNION ALL')||q.includes('SET STATEMENT')?samples:[video]]} as unknown as Connection;
    const build=(snapshot=current.snapshot)=>buildVideoIndex(path,db,snapshot,now,new AbortController().signal);
    const meta=await build();
    const queries:string[]=[];
    const reader:Reader={async rows<T extends Row>(q:Parameters<Reader['rows']>[0]){
        const {sql}=dialect.sqlToQuery(q);
        queries.push(sql);
        const rows:Row[]=sql.includes('SELECT c.run_id')?[{run_id:'archive'}]:sql.includes('COUNT(*) AS total')?[{total:1}]:
            sql.includes('LIMIT 20')?samples:[{...video,matched_total:1}];
        return rows as T[];
    },async close(){}};
    return {path,store,build,meta,reader,queries};
}

it('publishes complete rolling matches, preserving original offsets, overlaps and template exclusions',async()=>{
    const {path,meta,reader,store,queries}=await fixture();
    expect(meta).toMatchObject({from:'2026-12-18 17:30:00',until:'2027-01-02 17:30:00',videos:1});
    const tags=await videoTagEvidence(reader,video.videoId,store,now);
    expect(queries).toHaveLength(1);
    expect(tags.rows.map(r=>r.text)).toEqual(['古巴','Cuba','古巴外交部','古巴']);
    expect(tags.rows[0]).toMatchObject({field:'title',start:2,end:4,key:termKey('古巴')});
    expect(recentCandidates(path,'cuba')?.candidates).toHaveLength(1);
    expect(recentCandidates(path,'古巴')?.candidates).toHaveLength(1);
    expect(recentCandidates(path,'古巴',undefined,meta.from)).toBeUndefined();
    expect(indexedVideo(path,{...input,channelId:2},meta.version)).toBeUndefined();
    expect(indexedVideo(path,{...input,pk:98},meta.version)).toBeUndefined();
});
it('rechecks new, older and edited text on demand and keeps the last index on failure',async()=>{
    const {store,path,reader,meta,build}=await fixture();
    const changed={...video,title:'新詞',description:'',pk:100};
    const edit={...reader,rows:async()=>[changed]} as unknown as Reader;
    expect((await videoTagEvidence(edit,video.videoId,store,now)).rows.map(r=>r.term)).toEqual(['新詞']);
    expect(indexedVideo(path,{...input,title:'改標題'},meta.version)).toBeUndefined();
    const next=trendVocabulary(base,{...active,labels:[['新詞',2]]},pool,now);
    store.installVocabulary(active,next);
    expect((await videoTagEvidence(reader,video.videoId,store,now))).toMatchObject({status:'matched',rows:[],version:next.snapshot.id});
    await expect(build({...next.snapshot,matchingRule:'exact-text-v1'})).rejects.toThrow();
    expect(indexedVideo(path,input,meta.version)?.rows).toHaveLength(4);
    await build(next.snapshot);
    expect(indexedVideo(path,input,meta.version)).toBeUndefined();
    expect(recentCandidates(path,'古巴')?.candidates).toEqual([]);
});
it('lists and hydrates only verified keyword hits with the matching version',async()=>{
    const {reader,store,queries,meta}=await fixture();
    const result=await reports(reader,()=>now,undefined,undefined,undefined,undefined,undefined,store)
        .videos({keyword:'古巴',from:'2026-12-27',to:'2027-01-02'});
    expect(result.evidenceCoverage).toMatchObject({vocabularyVersion:meta.version,indexedVideos:1});
    expect(result.rows[0].keywordEvidence?.map(hit=>hit.field)).toEqual(['title','description']);
    const query=queries.find(q=>q.includes('JSON_TABLE'))!;
    for(const clause of ['m.channel_id=v.u_id','BINARY v.videoId=BINARY m.video_id','source_text_sha256=BINARY SHA2','newer.pk>v.pk'])expect(query).toContain(clause);
    expect(query).not.toContain('ts_video_tag_evidence');
});

it('keeps supplementary characters intact at both snippet boundaries',()=>{
    for(const lead of [8,40]){
        const start=lead+1, end=start+2;
        const title='👉'+'a'.repeat(lead-1)+'古巴'+'b'.repeat(39)+'🌐';
        const [hit]=renderHits({...input,title},[['title',start,end,'古巴']],'v',now.toISOString(),lead).rows;
        expect(hit.snippet).toEqual('a'.repeat(lead-1)+'古巴'+'b'.repeat(39));
        expect(hit.snippet.slice(start-hit.snippetStart,end-hit.snippetStart)).toEqual('古巴');
    }
});

import {computeRanking} from '../../runtime/video-ranking.js';
import {rankingPoolWindows} from '../src/reports/tag-ranked-pool.js';
import {vocabulary} from '../src/reports/vocabulary.js';
import {catalogRecord} from '../../jobs/src/register-catalog.js';
import {sourceTextFingerprint} from '../../shared/video-fingerprint.js';
it('publishes one catalog, per-video index, ranking and review key set and rejects mixed versions',async()=>{
    const {store,reader}=await fixture();
    const labels={...active,checksum:'a'.repeat(64)};
    const candidate=trendVocabulary(base,labels,pool,now),{snapshot}=candidate;
    const record={id:snapshot.id,checksum:labels.checksum,active:labels.id,base:base.id,
        publishedAt:snapshot.publishedAt,terms:snapshot.terms.map(t=>t.term)};
    expect(catalogRecord(record).count).toBe(snapshot.terms.length);
    expect(()=>catalogRecord({...record,terms:['古巴']})).toThrow();
    const range=rankingPoolWindows(now);
    const qualified=(window:typeof range.week)=>({provenance:{window},entries:[{tag:'古巴'}]}) as RankedPool;
    const pools={today:qualified(range.today),week:qualified(range.week)};
    const rows=['2027-01-02 11:00:00','2027-01-01 10:00:00','2026-12-26 11:00:00']
        .map((publishedAt,i)=>({...video,publishedAt,viewCount:50,pk:100+i,videoId:'VideoTest0'+i}));
    const db={query:async(q:string)=>[q.includes('UNION ALL')||q.includes('SET STATEMENT')?samples:
        q.startsWith('SELECT pk,LEFT')?[rows[0]]:rows.map(r=>({...r,digest:sourceTextFingerprint(r.title,r.description)}))]} as unknown as Connection;
    const path=store.videoPath(0);
    await buildVideoIndex(path,db,snapshot,now,new AbortController().signal);
    const windows=computeRanking(path,snapshot,pools,[]);
    const hits=recentCandidates(path,'古巴','2027-01-01 17:30:00','2027-01-02 17:30:00',true);
    expect(hits?.candidates.map(r=>[r[0],r[4]])).toEqual([[100,'2027-01-02 11:00:00']]);
    expect(windows.keywordToday.rows[0]).toMatchObject({term:'古巴',videoCount:1,titleVideos:1,descriptionOnlyVideos:0});
    expect(windows.keywords.rows[0]).toMatchObject({videoCount:2,views:100,channelCount:1,representativeVideoId:'VideoTest00'});
    expect(windows.keywordToday.rows[0]!.trend.filter(d=>d.heat)).toHaveLength(2);
    const publication={slot:0,windows,revision:'one',pools,excluded:[]};
    store.installVocabulary(labels,candidate,publication);
    expect(store.reviewTerm(snapshot.id,termKey('古巴'))?.term).toBe('古巴');
    expect(store.reviewTerm(base.id,termKey('古巴'))).toBeUndefined();
    expect((await vocabulary(reader,{scope:'evidence',q:'古巴'},undefined,now,store)).version).toBe(snapshot.id);
    expect(()=>store.installVocabulary(labels,current,publication)).toThrow();
    expect(store.catalogVersion()).toBe(snapshot.id);
    expect(computeRanking(path,snapshot,pools,[termKey('古巴')]).keywords.rows).toEqual([]);
    expect(recentCandidates(store.videoPath(),'古巴')?.candidates).toHaveLength(3);
    rows[0]!.title='更正';rows[0]!.description='';rows.pop();rows[1]!.viewCount=75;
    await buildVideoIndex(store.videoPath(1),db,snapshot,now,new AbortController().signal,undefined,path);
    expect(recentCandidates(store.videoPath(1),'古巴')?.candidates).toHaveLength(1);
    expect(store.publishedRanking()?.keywords.rows[0]?.views).toBe(100);
    expect(store.publishedTags(range.week)).toBeUndefined();
    const advance=(minutes:number)=>{
        const next=rankingPoolWindows(new Date(+now+minutes*60000));
        store.installVocabulary(labels,candidate,{...publication,revision:String(minutes),
            pools:{today:qualified(next.today),week:qualified(next.week)}});
    };
    advance(10);
    expect(store.publishedTags(range.week)).toEqual(['古巴']);
    expect(store.publishedTags(range.today)).toEqual(['古巴']);
    expect(store.publishedTags({...range.week,until:range.today.since})).toBeUndefined();
    const reopened=new TrendStore(store.path);
    try{expect(reopened.publishedTags(range.week)).toEqual(['古巴']);}finally{reopened.close();}
    advance(15*24*60);
    expect(store.publishedTags(range.week)).toBeUndefined();
});

import {verifyRankedEdits} from '../src/reports/keyword-evidence.js';
import {sql} from 'drizzle-orm';
it('revalidates edits that retain the ranked term, and excludes edits that dropped it',async()=>{
    const {store,path}=await fixture();
    const recent=recentCandidates(path,'古巴','2027-01-01 00:00:00','2027-01-02 00:00:00',true)!;
    const old=recent.candidates[0]![2];
    const source={...video,title:'已更新',description:''};
    const reader={async rows(q:Parameters<Reader['rows']>[0]){
        return dialect.sqlToQuery(q).sql.includes('LIMIT 20')?samples:[source];
    },async close(){}} as unknown as Reader;
    expect((await verifyRankedEdits(reader,store,recent,'古巴',sql``,now)).size).toBe(0);
    expect(recent.candidates[0]![2]).toBe(old);
    source.title='古巴已更新';
    const result=await verifyRankedEdits(reader,store,recent,'古巴',sql``,now);
    expect(result.get(video.pk)?.evidence.rows[0]?.snippet).toBe(source.title);
    expect(recent.candidates[0]![2]).toBe(sourceTextFingerprint(source.title,''));
});
