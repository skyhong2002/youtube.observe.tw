import {mayorVideoDayLookup} from '../src/reports/mayor-person.js';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {build,appendChanges} from '../../runtime/search-build.js';
import {archiveIndex} from '../src/search-index.js';
import {createReader} from '../src/db/client.js';
import {reports} from '../src/reports/service.js';
import {beforeAll,afterAll,describe,it,expect} from 'vitest';
import mysql,{type Connection,type RowDataPacket} from 'mysql2/promise';
import {randomInt,randomUUID} from 'node:crypto';
import {MySqlDialect} from 'drizzle-orm/mysql-core';
import {buildApp} from '../src/app.js';
import {assertTestDatabaseUrl} from '../../shared/test-database.js';
const url=process.env.TEST_DATABASE_URL?assertTestDatabaseUrl(process.env.TEST_DATABASE_URL):undefined;
describe.skipIf(!url)('indexed full-history video search on isolated MariaDB',()=>{
 const uid=randomInt(510000000,520000000),prefix=randomUUID().replaceAll('-','').slice(0,8),term='search-'+uid,app=buildApp({databaseUrl:url,dataset:'fixture',clock:()=>new Date('2034-07-12T04:00:00Z')});let db:Connection;
 beforeAll(async()=>{db=await mysql.createConnection({uri:url!,dateStrings:true});await db.execute("INSERT INTO urt_count(u_id,ctime,tags) VALUES(?,'2034-07-12','[1][999]')",[uid]);
  const values=Array.from({length:1010},(_,i)=>[uid,prefix+(i===0?'Aa01':i===1?'aa01':String(i).padStart(4,'0')),i===0?'description-only':term, i===0?'前'.repeat(300)+term+' %_='+'後'.repeat(300):'plain description',i%2?'2034-07-12 09:00:00':'2034-07-11 09:00:00',i%3===0?null:i%31,i%7,i%5]);
  await db.query("INSERT INTO urt_video(u_id,videoId,title,description,publishedAt,viewCount,likeCount,commentCount,ctime,id,channelId,channelTitle,thumbnails,playlistId,position) VALUES "+values.map(()=>"(?,?,?,?,?,?,?,?,'2034-07-12','fixture','fixture','fixture','','fixture',0)").join(','),values.flat());
 });
 it('uses the archive superset, exact SQL, edits, inserts, cursors and channel/date filters together',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'yt-search-'));
  const reader=createReader(url);
  const conn=await mysql.createConnection({uri:url!,dateStrings:true});
  const id=prefix+'Aa01',special='臺灣古巴%_=Ａé🐸',key=prefix+'new1';
  try{
   await conn.execute("UPDATE urt_video SET title=?,ctime='2020-01-01' WHERE u_id=? AND BINARY videoId=BINARY ?",[special,uid,id]);
   await conn.execute("UPDATE urt_video SET ctime='2020-01-01' WHERE u_id=?",[uid]);
   await build(conn,dir,true,10485760);
   const index=archiveIndex(dir);
   try{
    const get=(q:string,extra:Record<string,string>={})=>reports(reader,()=>new Date('2034-07-12T04:00:00Z'),undefined,undefined,undefined,undefined,undefined,undefined,async input=>index.lookup(input)).videos({q,channelId:String(uid),limit:'2',...extra});
    const cold=await get('古巴');
    await index.warm();
    expect((await get('古巴')).rows).toEqual(cold.rows);
    expect(index.lookup({text:term,channels:[uid],lower:'2099-01-01 00:00:00'}).keys).toHaveLength(0);
    for(const q of ['古巴','%_=','aE','🐸','臺','前前','%_=Ａé🐸']){
     expect((await get(q)).rows.map(r=>r.id)).toEqual([id]);
    }
    expect((await get('巴臺')).rows).toEqual([]);
    expect((await get('古巴',{from:'2034-07-12'})).rows).toEqual([]);
    const annual=mayorVideoDayLookup(reader,async input=>index.lookup(input));
    expect(await annual('2034-07-12','古巴%_=')).toBe('2034-07-11');
    expect(await annual('2034-07-10','古巴%_=')).toBeNull();
    const windows:(string|undefined)[]=[];
    const broad=reports(reader,()=>new Date('2034-07-12T04:00:00Z'),undefined,undefined,undefined,undefined,undefined,undefined,
        async input=>{windows.push(input.lower);return input.lower?index.lookup(input):{keys:new Uint32Array(),since:'2020-01-01 00:00:00',high:0,broad:true};});
    const scoped={channelId:String(uid),limit:'2'};
    expect((await broad.videos({...scoped,q:term})).rows.map(v=>v.id)).toEqual((await get(term)).rows.map(v=>v.id));
    expect(windows).toHaveLength(2);windows.length=0;
    const deep=await broad.videos({...scoped,q:term,offset:'1001'});
    expect(deep.hasNext).toBe(true);
    expect(deep.rows.map(v=>v.id)).toEqual((await get(term,{offset:'1001'})).rows.map(v=>v.id));
    expect(windows).toEqual([undefined,'2034-04-13 12:00:00']);windows.length=0;
    for(const column of ['viewCount','commentCount','likeCount']){
        const ranked=await broad.videos({...scoped,q:term,column,offset:'3'});
        expect(ranked.rows.map(v=>v.id)).toEqual((await get(term,{column,offset:'3'})).rows.map(v=>v.id));
        expect(ranked.hasNext).toBe(true);
    }
    windows.length=0;
    // A prefix lacking an extra hit still has to check earlier history.
    expect((await broad.videos({...scoped,q:'古巴'})).rows.map(v=>v.id)).toEqual([id]);
    expect(windows).toHaveLength(5);
    const first=await get(term),second=await get(term,{cursor:first.nextCursor!});
    expect(second.rows).toHaveLength(2);
    expect(second.rows.some(r=>first.rows.some(x=>x.id===r.id))).toBe(false);
    await conn.execute("UPDATE urt_video SET title='變更標題',ctime=UTC_TIMESTAMP()+INTERVAL 435 MINUTE WHERE u_id=? AND BINARY videoId=BINARY ?",[uid,id]);
    await conn.execute("INSERT INTO urt_video(u_id,videoId,title,description,publishedAt,ctime,id,channelId,channelTitle,thumbnails,playlistId,position) VALUES(?,?,'變更標題','','2034-07-12','2020-01-01','test','test','test','','test',0)",[uid,key]);
    expect((await get('古巴')).rows).toEqual([]);
    expect((await get('變更標題')).rows.map(r=>r.id)).toEqual([key,id]);
    await appendChanges(conn,dir,10485760);
    expect((await get('變更標題',{column:'viewCount'})).rows.map(r=>r.id).sort()).toEqual([key,id].sort());
   }finally{index.close();}
  }finally{
   await conn.execute('DELETE FROM urt_video WHERE u_id=? AND BINARY videoId=BINARY ?',[uid,key]);
   await conn.execute("UPDATE urt_video SET title='description-only',ctime='2034-07-12' WHERE u_id=? AND BINARY videoId=BINARY ?",[uid,id]);
   await reader.close();conn.destroy();rmSync(dir,{recursive:true,force:true});
  }
 });
 afterAll(async()=>{await app.close();if(db){await db.execute('DELETE FROM urt_video WHERE u_id=?',[uid]);await db.execute('DELETE FROM urt_count WHERE u_id=?',[uid]);await db.end();}});
 const get=async(query:Record<string,string>)=>{const response=await app.inject('/api/v1/videos?'+new URLSearchParams({q:term,...query}));expect(response.statusCode,response.body).toBe(200);return response.json().data;};
 it('preserves 1000-row pages, all four sort metrics, null ordering and primary-key tie breaks',async()=>{
  for(const column of ['publishedAt','viewCount','likeCount','commentCount']){const data=await get({column,limit:'1000'}),[expected]=await db.query<RowDataPacket[]>('SELECT videoId FROM urt_video WHERE u_id=? ORDER BY `'+column+'` DESC,pk DESC LIMIT 1000',[uid]);expect(data).toMatchObject({total:null,totalStatus:'not-computed',hasNext:true});expect(data.rows.map((row:any)=>row.id)).toEqual(expected.map(row=>row.videoId));}
 });
 it('preserves default 50, title or description membership, binary IDs, offsets beyond total and zero matches',async()=>{
  expect((await get({})).rows).toHaveLength(50);const data=await get({limit:'1000',offset:'10'}),[expected]=await db.query<RowDataPacket[]>('SELECT videoId FROM urt_video WHERE u_id=? ORDER BY publishedAt DESC,pk DESC LIMIT 1000 OFFSET 10',[uid]);expect(data.rows.map((row:any)=>row.id)).toEqual(expected.map(row=>row.videoId));expect(await get({offset:'100000'})).toMatchObject({rows:[],total:null,totalStatus:'not-computed',hasNext:false});expect(await get({q:term+'absent'})).toMatchObject({rows:[],total:null,totalStatus:'not-computed',hasNext:false});
  const literal=await get({q:'%_=',channelIds:String(uid)});expect(literal).toMatchObject({total:null,hasNext:false});expect(literal.rows).toHaveLength(1);expect(literal.rows[0].id).toBe(prefix+'Aa01');
  expect(literal.rows[0].description).toContain('%_=');
  expect(literal.rows[0].description.length).toBeLessThanOrEqual(160);
  expect((await get({q:'',channelIds:String(uid),limit:'1'})).rows[0].description).toBe('');
  const all=await get({limit:'1000',offset:'10',column:'likeCount'});expect(all.rows.map((row:any)=>row.id)).toEqual((await db.query<RowDataPacket[]>('SELECT videoId FROM urt_video WHERE u_id=? ORDER BY likeCount DESC,pk DESC LIMIT 1000 OFFSET 10',[uid]))[0].map(row=>row.videoId));
 });
 it('retains channel/date/hours/min and intersecting taxonomy filters before exact count/pagination',async()=>{
  const query={channelIds:String(uid),tagid:'1',or:'999,888',not:'77',from:'2034-07-12',to:'2034-07-12',hours:'24',min:'12',column:'viewCount',limit:'50',offset:'3'},data=await get(query),[expected]=await db.query<RowDataPacket[]>("SELECT videoId FROM urt_video WHERE u_id=? AND publishedAt>='2034-07-12 00:00:00' AND publishedAt<='2034-07-12 23:59:59' AND publishedAt>='2034-07-11 12:00:00' AND viewCount>=12 ORDER BY viewCount DESC,pk DESC",[uid]);expect(data.total).toBeNull();expect(data.hasNext).toBe(expected.length>53);expect(data.rows.map((row:any)=>row.id)).toEqual(expected.slice(3,53).map(row=>row.videoId));expect(await get({channelId:String(uid),not:'1'})).toMatchObject({rows:[],total:null,totalStatus:'not-computed',hasNext:false});
 });
 it('rechecks text membership on selected primary keys when the writer changes text between statements',async()=>{
  const connection=await mysql.createConnection({uri:url!,dateStrings:true}),dialect=new MySqlDialect();let changed=false;
  const racing=buildApp({reader:{rows:async query=>{const q=dialect.sqlToQuery(query),rows=(await connection.execute('SET STATEMENT max_statement_time=5 FOR '+q.sql,q.params as any))[0] as any[];if(q.sql.includes('MIN(boundary.')&&!changed){changed=true;await connection.execute("UPDATE urt_video SET title='changed out of search',description='changed' WHERE u_id=?",[uid]);}return rows as any;},close:async()=>{await connection.end();}}});
  try{const response=await racing.inject('/api/v1/videos?'+new URLSearchParams({q:term,limit:'1'}));expect(response.statusCode,response.body).toBe(200);expect(response.json().data).toMatchObject({rows:[],total:null,totalStatus:'not-computed',hasNext:false});}finally{await racing.close();await db.execute('UPDATE urt_video SET title=?,description=? WHERE u_id=? AND title=?',[term,'plain description',uid,'changed out of search']);}
 });
 it('uses a verified tag metric prefix or the exact channel-first fallback, including sparse and empty pages',async()=>{
  for(const offset of [0,1000,1010]){
   const data=await get({q:'',tagid:'999',column:'commentCount',limit:'10',offset:String(offset)});
   const [expected]=await db.query<RowDataPacket[]>('SELECT v.videoId FROM urt_video v JOIN urt_count n ON v.u_id=n.u_id WHERE n.tags LIKE ? ORDER BY v.commentCount DESC,v.pk DESC LIMIT 11 OFFSET ?',['%[999]%',offset]);
   expect(data.rows.map((r:any)=>r.id)).toEqual(expected.slice(0,10).map(r=>r.videoId));
   expect(data.hasNext).toBe(expected.length>10);
   expect(data.total).toBe(1010);
  }
  expect(await get({q:'',or:'999',not:'999',column:'likeCount'})).toMatchObject({rows:[],total:0,hasNext:false});
 });
 it('intersects owner keys with metric prefixes and still checks a sparse tail or an extra filter',async()=>{
  for(const offset of [0,1000,1010])for(const min of ['', '25']){
   const data=await get({q:'',channelId:String(uid),column:'likeCount',limit:'10',offset:String(offset),min});
   const [expected]=await db.query<RowDataPacket[]>('SELECT videoId FROM urt_video WHERE u_id=?'+(min?' AND viewCount>=25':'')+' ORDER BY likeCount DESC,pk DESC LIMIT 11 OFFSET ?',[uid,offset]);
   expect(data.rows.map((r:any)=>r.id)).toEqual(expected.slice(0,10).map(r=>r.videoId));
   expect(data.hasNext).toBe(expected.length>10);
  }
 });
 it('retains exact nontext counts and limit+1 pagination across a NULL metric tail and all ties',async()=>{
  for(const column of ['publishedAt','viewCount','likeCount','commentCount'])for(const offset of [0,1000,100000]){const response=await app.inject('/api/v1/videos?'+new URLSearchParams({channelIds:String(uid),column,limit:'10',offset:String(offset)}));expect(response.statusCode,response.body).toBe(200);const data=response.json().data,[expected]=await db.query<RowDataPacket[]>('SELECT videoId FROM urt_video WHERE u_id=? ORDER BY `'+column+'` DESC,pk DESC LIMIT 11 OFFSET ?',[uid,offset]);expect(data).toMatchObject({total:1010,totalStatus:'exact',hasNext:expected.length>10});expect(data.rows.map((row:any)=>row.id)).toEqual(expected.slice(0,10).map(row=>row.videoId));}
 });
});
