import {readFile} from 'node:fs/promises';
import {createHash,randomBytes} from 'node:crypto';
import mysql,{type Connection,type RowDataPacket} from 'mysql2/promise';
import {MySqlDialect} from 'drizzle-orm/mysql-core';
import {beforeAll,afterAll,it,describe,expect} from 'vitest';
import {DataSourceUnavailable,type Reader} from '../src/db/client.js';
import {videoTextDigest} from '../src/reports/video-digest.js';
import {videoTagEvidence} from '../src/reports/vocabulary.js';
import {reports} from '../src/reports/service.js';
import {sourceTextFingerprint} from '../../shared/video-fingerprint.js';
import {assertTestDatabaseUrl} from '../../shared/test-database.js';
const url=process.env.TEST_DATABASE_URL?assertTestDatabaseUrl(process.env.TEST_DATABASE_URL):undefined;
const dialect=new MySqlDialect();
const clock=()=>new Date('2026-10-12T04:00:00Z');
describe.skipIf(!url)('candidate-first keyword reports on isolated real MariaDB tables',()=>{
 const prefix='kw_'+randomBytes(5).toString('hex')+'_';
 const tables=['urt_video','urt_count','ts_vocabulary_runs','ts_vocabulary_current','ts_video_tag_matches','ts_video_tag_evidence'];
 const replace=(statement:string)=>statement.replace(new RegExp('\\b('+tables.join('|')+')\\b','g'),name=>prefix+name);
 const created:string[]=[];let db:Connection;
 const queries:Array<ReturnType<typeof dialect.sqlToQuery>>=[];
 let coverageTimeout=false,observedDeadline=false;
 const reader:Reader={async rows(q){const query=dialect.sqlToQuery(q);queries.push(query);
  try{
   if(coverageTimeout&&query.sql.includes('AS sourceVideos')){
    await db.query('SET STATEMENT max_statement_time=0.01 FOR SELECT SLEEP(0.1)');
    throw new Error('Expected actual MariaDB deadline');
   }
   const[rows]=await db.query<RowDataPacket[]>('SET STATEMENT max_statement_time=2 FOR '+replace(query.sql),query.params);return rows as never;
  }catch(error){const e=error as {errno?:number};if(e.errno===1969){observedDeadline=true;throw new DataSourceUnavailable();}throw error;}
 },async close(){}};
 const term='交通',key=createHash('sha256').update('https://tag.observe.tw\0'+term).digest('hex');
 const ids=['CandAa00001','Candaa00001','CandOld0001','CandStale01','CandWrong01','CandPad0001','CandMulti01'];
 beforeAll(async()=>{
  db=await mysql.createConnection({uri:url!,dateStrings:true,supportBigNumbers:true,bigNumberStrings:true,timezone:'+08:00'});
  const ddl=(await Promise.all([
   '../../migrations/000-legacy-dashboard-baseline.sql','../../jobs/migrations/001_vocabulary.sql','../../jobs/migrations/002_video_tag_evidence.sql',
  ].map(path=>readFile(new URL(path,import.meta.url),'utf8')))).join('\n');
  for(const name of tables){const definition=new RegExp('CREATE TABLE IF NOT EXISTS `?'+name+'`? \\([\\s\\S]*?\\) ENGINE=[^;]+;').exec(ddl)?.[0];if(!definition)throw new Error('Missing test DDL');await db.query(replace(definition));created.push(name);}
  await db.query(replace("INSERT INTO ts_vocabulary_runs(id,window_since,window_until,status,snapshot) VALUES('candidate-v1','','','published',?)"),[JSON.stringify({terms:[{key,term}]})]);
  await db.query(replace("INSERT INTO ts_vocabulary_current VALUES('https://tag.observe.tw','candidate-v1')"));
  await db.query(replace("INSERT INTO urt_count(u_id,ctime,tags) VALUES(1,'2026-10-01','[1]'),(2,'2026-10-01','[2]')"));
  for(const [i,id] of ids.entries()){
   const pk=i+1,title=term+'標題',published=i===2?'2020-01-01 00:00:00':'2026-10-11 12:00:00';
   await db.query(replace("INSERT INTO urt_video(pk,ctime,mtime,u_id,id,publishedAt,channelId,title,thumbnails,channelTitle,playlistId,position,videoId,description,viewCount,likeCount,commentCount) VALUES(?,'2026-10-01','2026-10-12',?,?,?,'UCfixture',?,'','Fixture','fixture',0,?,'原文',?,10,20)"),[pk,i===2?2:1,id,published,title,id,i===2?500:100]);
   await db.query(replace("INSERT INTO ts_video_tag_matches(video_id,vocabulary_version,source_pk,source_text_sha256,rule_version,evidence_count) VALUES(?,'candidate-v1',?,?,'exact-text-v1',1)"),[id,i===4?0:pk,sourceTextFingerprint(i===3?'stale title':title,'原文')]);
   for(let occurrence=0;occurrence<(i===6?3:1);occurrence++)await db.query(replace("INSERT INTO ts_video_tag_evidence(video_id,vocabulary_version,term_key,term,source,field_name,start_offset,end_offset,matched_text,snippet,snippet_start,rule_version) VALUES(?,'candidate-v1',?,?,'https://tag.observe.tw','title',?,?,'交通','交通',0,'exact-text-v1')"),[id,key,i===5?'交通 ':term,occurrence*2,occurrence*2+2]);
  }
  // Noise is newer than the rare evidence, exercising the former full-history
  // walk. Only the candidate term range should drive video row lookups now.
  for(let start=0;start<12000;start+=1000){const rows=Array.from({length:1000},(_,j)=>{const n=start+j,id='Noise'+String(n).padStart(6,'0');return [100+n,'2026-10-12','2026-10-12',1,id,'2026-10-12 08:00:00','UCfixture','unrelated','','Fixture','fixture',0,id,'',0];});await db.query(replace('INSERT INTO urt_video(pk,ctime,mtime,u_id,id,publishedAt,channelId,title,thumbnails,channelTitle,playlistId,position,videoId,description,viewCount) VALUES ?'),[rows]);}
 },15000);
 afterAll(async()=>{try{for(const name of [...created].reverse())await db.query('DROP TABLE `'+prefix+name+'`');}finally{await db?.end();}});
 it('returns rare all-history matches once, excluding stale text/PK and padded labels while preserving case-distinct IDs',async()=>{
  const result=await reports(reader,clock).videos({keyword:term});
  expect(result.rows.map(r=>r.id)).toEqual([ids[6],ids[1],ids[0],ids[2]]);expect(result.total).toBe(4);expect(result.hasNext).toBe(false);
  expect(result.evidenceCoverage).toMatchObject({coverageStatus:'not-calculated',sourceVideos:null,keywordMatchedVideos:4});
 });
 it('handles zero-match no-date reads without imposing a hidden time or candidate cap',async()=>{
  const result=await reports(reader,clock).videos({keyword:'不存在的維護詞'});
  expect(result).toMatchObject({rows:[],total:0,hasNext:false,totalStatus:'exact'});
  expect(result.evidenceCoverage?.sourceVideos).toBeNull();
 });
 it('preserves ties, offset/limits, metric order and scope filters',async()=>{
  const service=reports(reader,clock);
  const page=await service.videos({keyword:term,limit:'1',offset:'1'});expect(page.rows.map(r=>r.id)).toEqual([ids[1]]);expect(page.hasNext).toBe(true);expect(page.total).toBe(4);
  expect((await service.videos({keyword:term,column:'viewCount',limit:'2'})).rows.map(r=>r.id)).toEqual([ids[2],ids[6]]);
  expect((await service.videos({keyword:term,channelId:'2'})).rows.map(r=>r.id)).toEqual([ids[2]]);
  expect((await service.videos({keyword:term,tagid:'1',days:'7'})).rows.map(r=>r.id)).toEqual([ids[6],ids[1],ids[0]]);
  expect((await service.videos({keyword:term,min:'101'})).rows.map(r=>r.id)).toEqual([ids[2]]);
  expect((await service.videos({keyword:'交通 '})).rows).toEqual([]);
 });
 it('resumes across equal publication times and keeps the exact total on an overshot offset',async()=>{
  const service=reports(reader,clock);
  const first=await service.videos({keyword:term,limit:'2'});
  expect(first.rows.map(r=>r.id)).toEqual([ids[6],ids[1]]);expect(first.nextCursor).toEqual(expect.any(String));
  const second=await service.videos({keyword:term,limit:'2',cursor:first.nextCursor});
  expect(second.rows.map(r=>r.id)).toEqual([ids[0],ids[2]]);
  expect(second).toMatchObject({hasNext:false,nextCursor:null,total:4,totalStatus:'exact'});
  expect(await service.videos({keyword:term,offset:'4'})).toMatchObject({rows:[],total:4,hasNext:false,totalStatus:'exact'});
 });
 it('EXPLAIN uses the term range index and match and video PK lookups instead of the publication index scan',async()=>{
  const relevant=queries.filter(q=>q.sql.includes('keyword_candidates')&&q.params.includes(term)).slice(0,3);
  expect(relevant).toHaveLength(3);
  for(const query of relevant){
   const[plan]=await db.query<RowDataPacket[]>('EXPLAIN '+replace(query.sql),query.params);
   const candidate=plan.find(row=>row.table==='e'&&row.key==='version_term');expect(candidate,JSON.stringify(plan)).toBeDefined();expect(['ref','range']).toContain(candidate!.type);
   const match=plan.find(row=>row.table==='m'&&row.key==='PRIMARY');expect(match?.type).toBe('eq_ref');
   const video=plan.find(row=>row.table==='v'&&row.id==match!.id&&row.key==='PRIMARY');expect(video,JSON.stringify(plan)).toBeDefined();expect(video!.key).toBe('PRIMARY');expect(['ref','eq_ref']).toContain(video!.type);expect(Number(video!.rows)).toBeLessThanOrEqual(1);
   const newer=plan.find(row=>row.table==='newer');expect(newer,JSON.stringify(plan)).toBeDefined();expect(newer!.key).toBe('videoId');expect(['ref','eq_ref']).toContain(newer!.type);
  }
 });
 it('skips newer-video lookups for sources excluded by the coverage tag filter',async()=>{
  // All 12,006 videos in this window belong to tag 1. Only the older video has tag 2.
  const start=queries.length;
  const result=await reports(reader,clock).videos({keyword:term,days:'7',tagid:'2'});
  expect(result.evidenceCoverage).toMatchObject({coverageStatus:'available',sourceVideos:0,freshVideos:0,staleVideos:0,unprocessedVideos:0});
  const coverage=queries.slice(start).find(q=>q.sql.includes('AS sourceVideos'))!;
  const [plan]=await db.query<RowDataPacket[]>('ANALYZE '+replace(coverage.sql),coverage.params);
  // MariaDB reports NULL actual rows for a lookup that was never executed.
  expect(plan.find(r=>r.table==='newer')?.r_rows,JSON.stringify(plan)).toBeNull();
 });
 it('retains exact selected rows after a real server coverage deadline and does not cache unavailable counts',async()=>{
  coverageTimeout=true;const service=reports(reader,clock);
  try{const result=await service.videos({keyword:term,from:'2020-01-01'});expect(observedDeadline).toBe(true);expect(result.total).toBe(4);expect(result.rows).toHaveLength(4);expect(result.evidenceCoverage).toMatchObject({coverageStatus:'unavailable',sourceVideos:null,freshVideos:null,staleVideos:null,unprocessedVideos:null});}
  finally{coverageTimeout=false;}
  expect((await service.videos({keyword:term,from:'2020-01-01'})).evidenceCoverage?.coverageStatus).toBe('available');
 });
 it('matches worker JSON bytes for control escapes next to literal backslashes in either field',async()=>{
  const digest=dialect.sqlToQuery(videoTextDigest()).sql;
  const controls=Array.from({length:32},(_,i)=>String.fromCharCode(i)).join('');
  const check=async(title:string|null,description:string|null)=>{
   const [rows]=await db.execute<RowDataPacket[]>(`SELECT ${digest} AS digest FROM (SELECT ? AS title,? AS description) v`,[title,description]);
   expect(rows[0]?.digest).toBe(sourceTextFingerprint(title??'',description??''));
  };
  await check(null,null);
  await check('中文 / English 🎬 e\u0301',null);
  await check(null,'line 1\n第二行\r\nline 3');
  await check('先"後','title and description');
  await check('literal','\\'.repeat(5000)+'\u000b\\u000B');
  for(const control of controls)await check('',control);
  for(const length of [4998,4999]){
   await check('台灣', '\\'.repeat(length)+'\u000b');
   await check('\u001f', '\\'.repeat(length)+'u000B');
  }
  for(let n=0;n<=5;n++){
   const slashes='\\'.repeat(n);
   const title=`台灣🎬"Ée\u0301${slashes}\u000b${slashes}\\u000B${controls}`;
   const description=`日本語 / [] , ${slashes}\u001f${slashes}\\u001F\\u001f"${controls}`;
   await check(title,'');
   await check('',description);
   await check(title,description);
   await check(String.raw`\u000B`,slashes+'u001F');
  }
 });
 it('keeps worker markers and snippets current but invalidates literal escape edits on the same PK',async()=>{
  await db.beginTransaction();
  try{
   const id=ids[0]!,title=term+'🎬\u000b',description='\\u000B「News」\u001a';
   await db.execute(replace('UPDATE urt_video SET title=?,description=? WHERE videoId=?'),[title,description,id]);
   await db.execute(replace('UPDATE ts_video_tag_matches SET source_text_sha256=? WHERE video_id=?'),[sourceTextFingerprint(title,description),id]);
   const read=()=>reports(reader,clock).videos({keyword:term,days:'7'});
   const before=await read();
   expect(before.evidenceCoverage).toMatchObject({freshVideos:4,staleVideos:2,keywordMatchedVideos:3});
   expect(before.rows.find(r=>r.id===id)?.keywordEvidence?.[0]?.snippet).toBe(term);
   expect((await videoTagEvidence(reader,id)).status).toBe('matched');
   await db.execute(replace('UPDATE urt_video SET description=? WHERE videoId=?'),[description.replace('000B','000b'),id]);
   const after=await read();
   expect(after.evidenceCoverage).toMatchObject({freshVideos:3,staleVideos:3,keywordMatchedVideos:2});
   expect(after.rows.map(r=>r.id)).not.toContain(id);
   expect((await videoTagEvidence(reader,id)).status).toBe('stale');
   // Never accept MariaDB's old uppercase escape digest as a second valid fingerprint.
   await db.execute(replace('UPDATE urt_video SET description=? WHERE videoId=?'),[description,id]);
   const wrong=JSON.stringify([title,description]).replace('\\u000b','\\u000B').replace('\\u001a','\\u001A');
   await db.execute(replace('UPDATE ts_video_tag_matches SET source_text_sha256=? WHERE video_id=?'),[createHash('sha256').update(wrong).digest('hex'),id]);
   expect((await read()).rows.map(r=>r.id)).not.toContain(id);
  }finally{await db.rollback();}
 });
 it('rejects an evidence rule mismatch and a marker pointing at a different video, even with a matching digest',async()=>{
  await db.beginTransaction();
  try{
   await db.query(replace("UPDATE ts_video_tag_evidence SET rule_version='wrong' WHERE video_id=?"),[ids[0]]);
   await db.query(replace("UPDATE ts_video_tag_matches SET source_pk=3,source_text_sha256=? WHERE video_id=?"),[sourceTextFingerprint(term+'標題','原文'),ids[1]]);
   const result=await reports(reader,clock).videos({keyword:term});
   expect(result.rows.map(r=>r.id)).toEqual([ids[6],ids[2]]);expect(result.total).toBe(2);
   expect((await reports(reader,clock).videos({keyword:term,offset:'100'}))).toMatchObject({rows:[],total:2});
  }finally{await db.rollback();}
 });
 it('bounds the recent scan, verifies tied rows and falls back when older evidence is buried',async()=>{
  await db.beginTransaction();
  try{
   await db.query(replace("INSERT INTO ts_video_tag_matches(video_id,vocabulary_version,source_pk,source_text_sha256,rule_version,evidence_count) SELECT videoId,'candidate-v1',pk,?,'exact-text-v1',1 FROM urt_video WHERE pk>=100"),[sourceTextFingerprint('unrelated','')]);
   await db.query(replace("INSERT INTO ts_video_tag_evidence(video_id,vocabulary_version,term_key,term,source,field_name,start_offset,end_offset,matched_text,snippet,snippet_start,rule_version) SELECT videoId,'candidate-v1',?,?,'https://tag.observe.tw','title',0,2,?,?,0,'exact-text-v1' FROM urt_video WHERE pk>=100"),[key,term,term,term]);
   await db.query(replace("UPDATE urt_video SET description='changed' WHERE pk=12099"));
   await db.query(replace('UPDATE ts_video_tag_matches SET source_pk=12097 WHERE source_pk=12098'));
   const start=queries.length;
   const first=await reports(reader,clock).videos({keyword:term,limit:'2'});
   expect(first.rows.map(r=>r.id)).toEqual(['Noise011997','Noise011996']);
   expect(first).toMatchObject({hasNext:true,total:null,totalStatus:'not-computed'});
   const recent=queries.slice(start).find(q=>q.sql.includes('recent_keys'))!;
   const [plan]=await db.query<RowDataPacket[]>('EXPLAIN '+replace(recent.sql),recent.params);
   const chronological=plan.find(r=>r.key==='publishedAt');
   expect(chronological?.type,JSON.stringify(plan)).toBe('index');
   // EXPLAIN can estimate the size of the entire index despite LIMIT.
   // Measure backward index steps on this connection for the page itself.
   const steps=async()=>Number((await db.query<RowDataPacket[]>("SHOW SESSION STATUS LIKE 'Handler_read_prev'"))[0][0]!.Value);
   const before=await steps();
   await db.query(replace(recent.sql),recent.params);
   const scanned=await steps()-before;
   expect(scanned).toBeGreaterThan(0);expect(scanned).toBeLessThanOrEqual(8192);
   expect(chronological!.Extra??'').not.toContain('filesort');
   expect(queries.slice(start).some(q=>q.sql.includes('keyword_candidates'))).toBe(false);
   // Keep the probe wide but leave no valid markers among the newest rows.
   await db.query(replace("UPDATE ts_video_tag_matches SET rule_version='old' WHERE source_pk>=100"));
   const buried=await reports(reader,clock).videos({keyword:term,limit:'2'});
   expect(buried.rows.map(r=>r.id)).toEqual([ids[6],ids[1]]);
   expect(buried).toMatchObject({hasNext:true,total:4,totalStatus:'exact'});
  }finally{await db.rollback();}
 });
 it('reads dense calendar windows, retaining deep pages, exact totals and coverage',async()=>{
  const before=queries.length;
  const rare=await reports(reader,clock).videos({keyword:term,days:'7'});
  expect(rare).toMatchObject({total:3,evidenceCoverage:{sourceVideos:12006,unprocessedVideos:12000}});
  expect(queries.slice(before).some(q=>q.sql.includes('keyword_candidates'))).toBe(true);
  await db.beginTransaction();
  try{
   await db.query(replace("INSERT INTO ts_video_tag_matches(video_id,vocabulary_version,source_pk,source_text_sha256,rule_version,evidence_count) SELECT videoId,'candidate-v1',pk,?,'exact-text-v1',1 FROM urt_video WHERE pk>=100"),[sourceTextFingerprint('unrelated','')]);
   await db.query(replace("INSERT INTO ts_video_tag_evidence(video_id,vocabulary_version,term_key,term,source,field_name,start_offset,end_offset,matched_text,snippet,snippet_start,rule_version) SELECT videoId,'candidate-v1',?,?,'https://tag.observe.tw','title',0,2,?,?,0,'exact-text-v1' FROM urt_video WHERE pk>=100"),[key,term,term,term]);
   const start=queries.length,service=reports(reader,clock);
   const deep=await service.videos({keyword:term,days:'7',offset:'12000',limit:'2'});
   expect(deep.rows.map(v=>v.id)).toEqual([ids[6],ids[1]]);
   expect(deep).toMatchObject({total:12003,totalStatus:'exact',hasNext:true,evidenceCoverage:{
    sourceVideos:12006,freshVideos:12004,staleVideos:2,unprocessedVideos:0,keywordMatchedVideos:12003}});
   const last=await service.videos({keyword:term,days:'7',limit:'2',cursor:deep.nextCursor});
   expect(last.rows.map(v=>v.id)).toEqual([ids[0]]);
   expect(last).toMatchObject({total:12003,hasNext:false});
   const day=await service.videos({keyword:term,from:'2026-10-11',to:'2026-10-11',offset:'3'});
   expect(day).toMatchObject({total:3,hasNext:false,rows:[],evidenceCoverage:{sourceVideos:6,freshVideos:4,staleVideos:2}});
   const reads=queries.slice(start);
   expect(reads.some(q=>q.sql.includes('keyword_candidates')||q.sql.includes('recent_keys'))).toBe(false);
   expect(reads.filter(q=>q.sql.includes('AS sourceVideos')).every(q=>q.sql.split('SHA2(').length===2)).toBe(true);
   // Drive the longer-window plan with repeated evidence. Never count the
   // occurrences, drop same-timestamp ties or infer exhaustion from 8192 PKs.
   await db.query(replace("INSERT INTO ts_video_tag_evidence(video_id,vocabulary_version,term_key,term,source,field_name,start_offset,end_offset,matched_text,snippet,snippet_start,rule_version) SELECT ?,'candidate-v1',?,?,'https://tag.observe.tw','title',seq,seq+2,?,?,0,'exact-text-v1' FROM seq_1_to_55000"),[ids[0],key,term,term,term]);
   const from=queries.length;
   const first=await service.videos({keyword:term,days:'30',limit:'2'});
   expect(first).toMatchObject({total:12003,totalStatus:'exact',hasNext:true});
   expect(first.rows.map(v=>v.id)).toEqual(['Noise011999','Noise011998']);
   const next=await service.videos({keyword:term,days:'30',limit:'2',cursor:first.nextCursor});
   expect(next.rows.map(v=>v.id)).toEqual(['Noise011997','Noise011996']);
   expect(next.total).toBe(12003);
   const filtered=await service.videos({keyword:term,from:'2026-09-01',to:'2026-10-12',limit:'2',min:'1'});
   expect(filtered.rows.map(v=>v.id)).toEqual([ids[6],ids[1]]);
   expect(filtered.total).toBe(3);
   const recent=queries.slice(from);
   expect(recent.filter(q=>q.sql.includes('window_keys'))).toHaveLength(3);
   expect(recent.filter(q=>q.sql.includes('COUNT(*) OVER() AS matched_total'))).toHaveLength(1);
  }finally{await db.rollback();}
 },15000);
 it('uses the covering ID range only above 8192 occurrences and verifies aliases before counting',async()=>{
  await db.beginTransaction();
  try{
   const aliases=['Hot','hot'].map(term=>({term,key:createHash('sha256').update('https://tag.observe.tw\0'+term).digest('hex')}));
   await db.query(replace("UPDATE ts_vocabulary_runs SET snapshot=? WHERE id='candidate-v1'"),[JSON.stringify({terms:aliases})]);
   const insert="INSERT INTO ts_video_tag_evidence(video_id,vocabulary_version,term_key,term,source,field_name,start_offset,end_offset,matched_text,snippet,snippet_start,rule_version) ";
   await db.query(replace(insert+"SELECT ?,'candidate-v1',?,'Hot','https://tag.observe.tw','title',seq,seq+3,'Hot','Hot',0,'exact-text-v1' FROM seq_1_to_8192"),[ids[0],aliases[0]!.key]);
   const query={keyword:'HOT',from:'2026-10-05',to:'2026-10-12',limit:'1'};
   const before=queries.length;
   expect(await reports(reader,clock).videos(query)).toMatchObject({total:1,hasNext:false,rows:[{id:ids[0]}]});
   expect(queries.slice(before).some(q=>q.sql.includes('term_ids'))).toBe(false);
   const add=async(i:number,term='hot',rule='exact-text-v1')=>db.query(replace(insert+"VALUES (?,'candidate-v1',?,?,'https://tag.observe.tw','title',0,3,'hot','hot',0,?)"),[ids[i],aliases[1]!.key,term,rule]);
   await add(1);
   const start=queries.length;
   expect(await reports(reader,clock).videos(query)).toMatchObject({total:2,hasNext:true,rows:[{id:ids[1]}]});
   const page=queries.slice(start).find(q=>q.sql.startsWith('SELECT v.pk'))!;
   expect(page.sql).toContain('term_ids.video_id=BINARY v.videoId');
   expect(page.sql).toContain('BINARY e.term=BINARY ?');
   // Duplicate alias, stale title, wrong source PK, padded label, wrong rule.
   await add(0);await add(2);await add(3);await add(4);await add(5,'hot ');await add(6,'hot','old');
   const checked=await reports(reader,clock).videos({...query,offset:'1'});
   expect(checked).toMatchObject({total:2,totalStatus:'exact',hasNext:false,rows:[{id:ids[0]}],evidenceCoverage:{sourceVideos:12006,freshVideos:4,staleVideos:2,unprocessedVideos:12000,keywordMatchedVideos:2}});
   const history=queries.length;
   expect(await reports(reader,clock).videos({keyword:'HOT',offset:'600'})).toMatchObject({rows:[],total:3,totalStatus:'exact'});
   expect(queries.slice(history).find(q=>q.sql.startsWith('SELECT v.pk'))?.sql).toContain('ORDER BY m.source_pk');
  }finally{await db.rollback();}
 });
 it('does not resurrect an old duplicate whose marker is still fresh for the older source PK',async()=>{
  await db.query(replace('ALTER TABLE urt_video DROP INDEX videoId, ADD INDEX videoId(videoId)'));
  // The newer row wins even outside the requested date and tag. A padded
  // ID compares equal under PAD SPACE but must not shadow the other video.
  await db.query(replace(`INSERT INTO urt_video(ctime,mtime,u_id,id,publishedAt,channelId,title,thumbnails,channelTitle,playlistId,position,videoId,description,viewCount)
   SELECT ctime,mtime,2,id,'2020-01-01',channelId,title,thumbnails,channelTitle,playlistId,position,IF(pk=1,videoId,CONCAT(videoId,' ')),description,viewCount
   FROM urt_video WHERE pk IN (1,2)`));
  const day=await reports(reader,clock).videos({keyword:term,from:'2026-10-11',to:'2026-10-11',tagid:'1'});
  expect(day.rows.map(r=>r.id)).toEqual([ids[6],ids[1]]);
  expect(day.evidenceCoverage).toMatchObject({sourceVideos:5,freshVideos:3,staleVideos:2,unprocessedVideos:0});
  // The dense plan must still inspect a newer copy outside the window,
  // and a PAD SPACE collision must not suppress the byte-distinct video.
  const read=()=>reports(reader,clock).videos({keyword:term,days:'90',limit:'1'});
  const dense=await read();
  expect(dense.evidenceCoverage).toMatchObject({sourceVideos:12005,freshVideos:3,staleVideos:2,unprocessedVideos:12000});
  expect(dense.rows.map(r=>r.id)).toEqual([ids[6]]);
  const next=await reports(reader,clock).videos({keyword:term,days:'90',limit:'1',cursor:dense.nextCursor});
  expect(next.rows.map(r=>r.id)).toEqual([ids[1]]);
  expect(next.evidenceCoverage).toEqual(dense.evidenceCoverage);
  // A later insert cannot enter a continuation, but it still supersedes the old row.
  await db.beginTransaction();
  try{
   await db.query(replace(`INSERT INTO urt_video(ctime,mtime,u_id,id,publishedAt,channelId,title,thumbnails,channelTitle,playlistId,position,videoId,description,viewCount)
    SELECT ctime,mtime,u_id,id,publishedAt,channelId,title,thumbnails,channelTitle,playlistId,position,videoId,description,viewCount
    FROM urt_video WHERE pk=2`));
   const changedPage=await reports(reader,clock).videos({keyword:term,days:'90',limit:'1',cursor:dense.nextCursor});
   expect(changedPage.rows).toEqual([]);
   expect(changedPage.evidenceCoverage).toMatchObject({sourceVideos:12004,freshVideos:2,staleVideos:2,unprocessedVideos:12000});
  }finally{await db.rollback();}
  // Widen the PK span without adding an in-scope row. Both plans must agree.
  await db.beginTransaction();
  try{
   await db.query(replace('UPDATE urt_video SET pk=90000 WHERE pk=3'));
   const sparse=await read();
   expect(sparse.rows).toEqual(dense.rows);
   expect(sparse.total).toBe(dense.total);
   expect(sparse.evidenceCoverage).toEqual(dense.evidenceCoverage);
  }finally{await db.rollback();}
  const result=await reports(reader,clock).videos({keyword:term});expect(result.rows.map(r=>r.id)).toEqual([ids[6],ids[1],ids[2]]);expect(result.total).toBe(3);
 });
});
