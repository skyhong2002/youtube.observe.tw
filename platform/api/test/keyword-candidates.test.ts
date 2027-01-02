import {it,expect} from 'vitest';
import type {SQL} from 'drizzle-orm';
import {MySqlDialect} from 'drizzle-orm/mysql-core';
import {DataQueryFailed,DataSourceUnavailable,type Reader,type Row} from '../src/db/client.js';
import {readerOperation} from '../src/db/observation.js';
import {reports} from '../src/reports/service.js';
import {buildApp} from '../src/app.js';
import {keywordCandidateSource} from '../src/reports/keyword-candidates.js';
const dialect=new MySqlDialect();
function fixture(options:{coverageError?:Error;selectionError?:Error;empty?:boolean;quality?:boolean;recent?:Row[]}={}){
 const queries:Array<ReturnType<typeof dialect.sqlToQuery> & {operation:string;statementMs?:number}>=[];
 const reader:Reader={async rows<T extends Row>(q:SQL,settings?:Parameters<Reader['rows']>[1]){
  const query=dialect.sqlToQuery(q);
  queries.push({...query,operation:readerOperation(query.sql,settings?.operation),statementMs:settings?.statementMs});
  let rows:Row[]=[];
  if(query.sql.includes('SELECT c.run_id'))rows=[{run_id:'published-v1',...(options.quality?{matching_rule:'youtube-quality-v2'}:{})}];
  else if(query.sql.includes('AS alias_snapshot_bytes'))rows=[{alias_snapshot_bytes:500,separate_terms:'true'}];
  else if(query.sql.includes('SELECT term_key,term FROM ts_vocabulary_terms'))rows=[{term_key:'a'.repeat(64),term:'AI'},{term_key:'b'.repeat(64),term:'ai'},{term_key:'c'.repeat(64),term:'rare'}];
  else if(query.sql.includes('AS wide_keyword'))rows=options.recent?[{wide_keyword:1}]:[];
  else if(query.sql.includes('AS sourceVideos')){if(options.coverageError)throw options.coverageError;rows=[{sourceVideos:1000000,freshVideos:1,staleVideos:2,unprocessedVideos:999997}];}
  else if(query.sql.includes('MIN(boundary')){if(options.selectionError)throw options.selectionError;rows=[{cutoff:options.empty?null:'2026-10-11 00:00:00',selected:options.empty?0:1,nulls:0}];}
  else if(query.sql.startsWith('SELECT COUNT(*) AS total'))rows=[{total:options.empty?0:1}];
  else if(query.sql.startsWith('SELECT v.pk')){if(options.selectionError)throw options.selectionError;const video={matched_total:Math.max(1,Number(query.params.at(-1))+1),pk:1,videoId:'Candidate01',u_id:1,title:'A',channelTitle:'Channel',publishedAt:'2026-10-11 00:00:00',mtime:'2026-10-11 00:00:00'};
   rows=options.empty?[]:query.sql.includes('recent_keys')?(options.recent??[]).map(row=>({...video,...row})):[video];}
  return rows as T[];
 },async close(){}};
 return {reader,queries};
}
it('distinguishes keyword listing work with one bounded page and total query',async()=>{
 const f=fixture();
 await reports(f.reader).videos({keyword:'rare',days:'7'});
 for(const [fragment,label] of [
  ['COUNT(*) OVER() AS matched_total','keyword-video-page'],

  ['AS sourceVideos','keyword-video-coverage'],
  ['keyword_snippets','keyword-video-snippets'],
 ] as const){
  const matches=f.queries.filter(q=>q.sql.includes(fragment));
  expect(matches,fragment).toHaveLength(1);
  expect(matches[0]!.operation).toBe(label);
  expect(matches[0]!.statementMs).toBe(label==='keyword-video-page'?10000:undefined);
 }
 expect(f.queries.map(q=>q.operation).join(' ')).not.toContain('rare');
});
it('materializes distinct exact term evidence before indexed byte-exact video lookup without truncating candidates',()=>{
 const query=dialect.sqlToQuery(keywordCandidateSource('v1',[{key:'a'.repeat(64),term:"新聞' OR 1=1 --"}],'exact-text-v1'));
 expect(query.sql).toContain('SELECT e.video_id FROM ts_video_tag_evidence e WHERE e.vocabulary_version=? AND e.rule_version=? AND ((e.term_key=? AND BINARY e.term=BINARY ?)) GROUP BY e.video_id ORDER BY NULL');
 expect(query.sql).toContain('STRAIGHT_JOIN urt_video v ON v.pk=m.source_pk AND BINARY v.videoId=BINARY m.video_id');
 expect(query.sql).toContain('BINARY m.video_id=BINARY keyword_candidates.video_id AND m.vocabulary_version=?');
 expect(query.sql).not.toContain('LIMIT');expect(query.sql).not.toContain("OR 1=1 --");expect(query.params).toEqual(['v1','exact-text-v1','a'.repeat(64),"新聞' OR 1=1 --",'v1']);
});
it('keeps rare keywords on the exact evidence path without scanning recent videos',async()=>{
 const f=fixture();const result=await reports(f.reader).videos({keyword:'rare'});
 expect(result.rows).toHaveLength(1);expect(result.total).toBe(1);
 const selection=f.queries.filter(q=>q.sql.includes('MIN(boundary')||q.sql.startsWith('SELECT v.pk')||q.sql.startsWith('SELECT COUNT(*) AS total'));
 expect(selection).toHaveLength(1);
 expect(f.queries.some(q=>q.sql.includes('recent_keys'))).toBe(false);
 expect(f.queries.find(q=>q.sql.includes('AS wide_keyword'))?.sql).toContain('LIMIT 1 OFFSET 8192');
 for(const q of selection){
  expect(q.sql).toContain('FROM (SELECT e.video_id');expect(q.sql).toContain('m.source_pk=v.pk');expect(q.sql).toContain('BINARY m.source_text_sha256=BINARY SHA2');
  expect(q.sql).toContain('AND BINARY e.term=BINARY ?');expect(q.sql).toContain('newer.pk>v.pk');expect(q.sql).toContain('BINARY newer.videoId=BINARY v.videoId');expect(q.sql).toContain('rule_version=');
 }
 expect(selection.some(q=>q.sql.includes('MIN(boundary'))).toBe(false);
 const rows=selection.find(q=>q.sql.startsWith('SELECT v.pk'))!;expect(rows.params.slice(-2)).toEqual([51,0]);expect(rows.sql).toContain('COUNT(*) OVER() AS matched_total');
});
it('zero-match no-date listing remains exact without a separate boundary query',async()=>{
 const f=fixture({empty:true});const result=await reports(f.reader).videos({keyword:'none'});
 expect(result).toMatchObject({rows:[],total:0,hasNext:false,totalStatus:'exact'});
 expect(f.queries.some(q=>q.sql.includes('MIN(boundary')||q.sql.includes('AS wide_keyword'))).toBe(false);
});
it('keeps non-keyword video source and metric boundary logic unchanged',async()=>{
 const f=fixture();await reports(f.reader).videos({column:'viewCount',limit:'5',offset:'10'});
 expect(f.queries.some(q=>q.sql.includes('keyword_candidates'))).toBe(false);
 expect(f.queries.find(q=>q.sql.includes('MIN(boundary'))?.operation).toBe('video-list-boundary');
 expect(f.queries.find(q=>q.sql.startsWith('SELECT COUNT(*) AS total'))?.operation).toBe('video-list-count');
 const boundary=f.queries.find(q=>q.sql.includes('MIN(boundary'))!;expect(boundary.sql).toContain('SELECT STRAIGHT_JOIN `v`.`viewCount`');expect(boundary.params.at(-1)).toBe(16);
});
it('returns usable results with null/unavailable coverage after deadline and retries coverage instead of caching partial success',async()=>{
 const f=fixture({coverageError:new DataSourceUnavailable()});const service=reports(f.reader);
 for(let i=0;i<2;i++){
  const result=await service.videos({keyword:'rare',from:'2026-10-01'});expect(result.rows).toHaveLength(1);
  expect(result.evidenceCoverage).toMatchObject({status:'synchronized',vocabularyVersion:'published-v1',coverageStatus:'unavailable',sourceVideos:null,freshVideos:null,staleVideos:null,unprocessedVideos:null,keywordMatchedVideos:1});
 }
 expect(f.queries.filter(q=>q.sql.includes('AS sourceVideos'))).toHaveLength(2);
});
it('preserves selection failures and coverage schema defects instead of disguising them as partial availability',async()=>{
 const bad=new DataQueryFailed('ER_BAD_FIELD_ERROR');await expect(reports(fixture({coverageError:bad}).reader).videos({keyword:'rare',from:'2026-10-01'})).rejects.toBe(bad);
 const down=new DataSourceUnavailable();await expect(reports(fixture({selectionError:down}).reader).videos({keyword:'rare'})).rejects.toBe(down);
});
it('reports the unavailable coverage warning in the public envelope without inventing zero or discarding rows',async()=>{
 const f=fixture({coverageError:new DataSourceUnavailable()});const app=buildApp({reader:f.reader});
 try{const r=await app.inject('/api/v1/keywords/rare/videos?from=2026-10-01');expect(r.statusCode).toBe(200);expect(r.headers['cache-control']).toBe('private, no-store');expect(r.json().data.rows).toHaveLength(1);expect(r.json().meta.coverage.coverageStatus).toBe('unavailable');expect(r.json().meta.warnings).toContain('比對涵蓋統計暫時無法取得；影片仍依有效比對證據顯示，未取得的統計不代表零。');}
 finally{await app.close();}
});

it('omits all-history coverage without scanning, preserving exact cached rows and explicit unknown statistics',async()=>{
 const f=fixture({coverageError:new Error('must never scan')});const service=reports(f.reader);
 for(let i=0;i<2;i++){const result=await service.videos({keyword:'rare'});expect(result.total).toBe(1);expect(result.evidenceCoverage).toMatchObject({coverageStatus:'not-calculated',sourceVideos:null,keywordMatchedVideos:1});}
 expect(f.queries.some(q=>q.sql.includes('AS sourceVideos'))).toBe(false);expect(f.queries.filter(q=>q.sql.includes('COUNT(*) OVER() AS matched_total'))).toHaveLength(1);
});

it.each([false,true])('rule quality=%s resolves actual case-alias pool keys and retains candidate-first freshness guards',async quality=>{
 const f=fixture({quality});await reports(f.reader).videos({keyword:'Ai'});
 const queries=f.queries.filter(q=>q.sql.includes('COUNT(*) OVER() AS matched_total')||q.sql.startsWith('SELECT COUNT(*) AS total'));
 expect(queries).toHaveLength(1);
 for(const q of queries){expect(q.sql).toContain('SELECT e.video_id');expect(q.sql).toContain('STRAIGHT_JOIN urt_video v ON v.pk=m.source_pk');expect(q.params).toContain('a'.repeat(64));expect(q.params).toContain('b'.repeat(64));expect(q.params).toContain('AI');expect(q.params).toContain('ai');expect(q.params).toContain(quality?'youtube-quality-v2':'exact-text-v1');expect(q.params).not.toContain('Ai');}
});

it('requires a verified extra row before omitting the total, then resumes by cursor on the complete source',async()=>{
 const f=fixture({recent:[{pk:2,videoId:'Candidate02'},{pk:1}]});
 const service=reports(f.reader),page=await service.videos({keyword:'rare',limit:'1'});
 expect(page.rows.map(row=>row.id)).toEqual(['Candidate02']);
 expect(page).toMatchObject({total:null,totalStatus:'not-computed',hasNext:true,nextCursor:expect.any(String),evidenceCoverage:{keywordMatchedVideos:null,totalStatus:'not-computed'}});
 expect(f.queries.some(q=>q.sql.startsWith('SELECT COUNT(*) AS total')||q.sql.includes('COUNT(*) OVER() AS matched_total'))).toBe(false);
 const recent=f.queries.find(q=>q.sql.includes('recent_keys'))!;
 expect(recent.operation).toBe('keyword-video-page');
 expect(f.queries.find(q=>q.sql.includes('AS cursor_max_pk'))?.operation).toBe('keyword-video-cursor');
 expect(recent.sql).toContain('ORDER BY publishedAt DESC,pk DESC LIMIT 8192');
 for(const predicate of ['BINARY m.video_id=BINARY v.videoId','m.source_pk=v.pk','BINARY e.video_id=BINARY m.video_id','e.rule_version=?','BINARY e.term=BINARY ?','BINARY m.source_text_sha256=BINARY SHA2','newer.pk>v.pk'])expect(recent.sql).toContain(predicate);
 expect(recent.params.slice(-2)).toEqual([2,0]);
 f.queries.length=0;
 const next=await service.videos({keyword:'rare',limit:'1',cursor:page.nextCursor});
 expect(next.rows.map(row=>row.id)).toEqual(['Candidate01']);
 expect(f.queries.some(q=>q.sql.includes('AS wide_keyword'))).toBe(false);
 expect(f.queries.some(q=>q.sql.includes(') page_keys')&&q.sql.includes('v.pk<?'))).toBe(true);
});
it.each([[],[{videoId:'Unproven001'}]].map(recent=>({recent})))('falls back to the complete page and total for an empty or inconclusive prefix $recent',async({recent})=>{
 const f=fixture({recent});const page=await reports(f.reader).videos({keyword:'rare',limit:'1'});
 expect(page).toMatchObject({total:1,totalStatus:'exact',hasNext:false,rows:[{id:'Candidate01'}]});
 expect(f.queries.filter(q=>q.sql.includes('recent_keys'))).toHaveLength(1);
 expect(f.queries.filter(q=>q.sql.includes('COUNT(*) OVER() AS matched_total'))).toHaveLength(1);
 expect(f.queries.filter(q=>q.sql.startsWith('SELECT COUNT(*) AS total'))).toHaveLength(0);
});
it('probes all maintained alias keys at the offset budget and verifies the term bytes and rule',async()=>{
 const f=fixture({quality:true,recent:[]});await reports(f.reader).videos({keyword:'Ai',offset:'462'});
 const probe=f.queries.find(q=>q.sql.includes('AS wide_keyword'))!;
 expect(probe.params).toEqual(['published-v1','a'.repeat(64),'b'.repeat(64)]);
 const recent=f.queries.find(q=>q.sql.includes('recent_keys'))!;
 expect(recent.params).toEqual(expect.arrayContaining(['AI','ai','youtube-quality-v2']));
 expect(recent.params.slice(-2)).toEqual([51,462]);
});
it('limits the prefix to unfiltered publishedAt pages within the offset budget',async()=>{
 for(const filter of [{column:'viewCount'},{from:'2026-10-01'},{to:'2026-10-01'},{days:'1'},{hours:'1'},{min:'0'},{q:'test'},{not:'1'},{tagid:'1'},{or:'1'},{channelId:'1'},{channelIds:'1,2'},{since:'2020-01-01T00:00:00.000Z',until:'2020-01-02T00:00:00.000Z'},{offset:'463'}]){
  const f=fixture({empty:true,recent:[]});await reports(f.reader).videos({keyword:'rare',...filter});
  expect(f.queries.some(q=>q.sql.includes('recent_keys')),JSON.stringify(filter)).toBe(false);
  expect(f.queries.some(q=>q.sql.includes('AS wide_keyword')),JSON.stringify(filter)).toBe('days' in filter);
 }
 const f=fixture({empty:true});await reports(f.reader).videos({keyword:'rare'},'taxonomy');
 expect(f.queries.some(q=>q.sql.includes('AS wide_keyword'))).toBe(false);
});
it('explains an uncounted keyword page without claiming to supply an exact total',async()=>{
 const f=fixture({recent:[{pk:2,videoId:'Candidate02'},{pk:1}]});
 const app=buildApp({reader:f.reader});
 try{
  const r=await app.inject('/api/v1/keywords/rare/videos?limit=1');
  expect(r.statusCode).toBe(200);
  const {data,meta}=r.json();
  expect(data).toMatchObject({total:null,totalStatus:'not-computed',hasNext:true});
  expect(meta.coverage).toMatchObject({coverageStatus:'not-calculated',keywordMatchedVideos:null});
  expect(meta.warnings).toContain('全歷史查詢未計算符合總數與全站比對涵蓋統計。請依 hasNext 判斷是否還有下一頁。');
  expect(meta.warnings.join(' ')).not.toContain('影片與符合筆數依有效比對證據提供');
 }finally{await app.close();}
});
it('distinguishes a count outage from a deliberately uncounted keyword page',async()=>{
 const {reader}=fixture({recent:[{pk:2,videoId:'Candidate02'},{pk:1}]});
 const app=buildApp({reader:{...reader,async rows<T extends Row>(q:SQL){
  if(dialect.sqlToQuery(q).sql.startsWith('SELECT COUNT(*) AS total'))throw new DataSourceUnavailable();
  return reader.rows<T>(q);
 }}});
 try{
  const first=await app.inject('/api/v1/keywords/rare/videos?limit=1');
  const r=await app.inject('/api/v1/keywords/rare/videos?limit=1&cursor='+first.json().data.nextCursor);
  expect(r.statusCode).toBe(200);
  const {data,meta}=r.json();
  expect(data).toMatchObject({total:null,totalStatus:'unavailable'});
  expect(data.rows).toHaveLength(1);
  expect(meta.warnings).toContain('符合總數暫時無法取得。全歷史查詢未計算全站比對涵蓋統計。請依 hasNext 判斷是否還有下一頁。');
  expect(meta.warnings.join(' ')).not.toContain('影片與符合筆數依有效比對證據提供');
 }finally{await app.close();}
});
