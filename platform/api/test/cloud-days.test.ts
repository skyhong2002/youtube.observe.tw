import {it,expect,describe,beforeAll,beforeEach,afterAll} from 'vitest';
import mysql,{type Connection} from 'mysql2/promise';
import {randomInt,randomUUID} from 'node:crypto';
import {cacheWeights,ReportReadBound,CACHE_PAYLOAD_BYTES} from '../src/reports/cache-weights.js';
import {cloudBaseline} from '../src/reports/cloud.js';
import {idList} from '../src/reports/query.js';
import {dayRanking,diffEnabled} from '../src/reports/day-ranking.js';
import {reportCacheKey} from '../../shared/report-cache-key.js';
import {assertTestDatabaseUrl} from '../../shared/test-database.js';
import {buildApp} from '../src/app.js';
it('bounded weighted decoder handles legacy envelopes, list/value records and same-named words',()=>{
 for(const value of [{keywords:{交通:{value:'3.5'}}},{tags_result:[{tag:'交通',count:'3.5'}]},{result:{data:{交通:3.5}}}])expect([...cacheWeights(JSON.stringify(value)).words]).toEqual([['交通',3.5]]);
 expect([...cacheWeights({tags:{weight:9},data:4,keywords:{count:2},result:3}).words]).toEqual([['tags',9],['data',4],['keywords',2],['result',3]]);
 expect([...cacheWeights({a:'0x10',b:true,c:null,d:'2e1'}).words]).toEqual([['d',20]]);expect(cacheWeights('{').status).toBe('malformed');expect(cacheWeights({交通:null}).status).toBe('malformed');expect([...cacheWeights([{tag:' 交通',count:2},{tag:'交通',count:3}]).words]).toEqual([['交通',3]]);expect(idList('5,5')).toEqual([5]);expect(cacheWeights({交通:0}).status).toBe('empty');for(const value of ['', ' null ',null])expect(cacheWeights(value).status).toBe('empty');const competing={result:{甲:1},tags_result:{乙:2},keywords:{丙:3}};expect([...cacheWeights(competing).words]).toEqual([['甲',1]]);expect([...cacheWeights(competing,{countFirst:true}).words]).toEqual([['乙',2]]);
});
it('weighted decoder refuses oversized payloads, too many terms and unsafe numeric weights',()=>{
 for(const value of [' '.repeat(CACHE_PAYLOAD_BYTES+1),Object.fromEntries(Array.from({length:20001},(_,i)=>[String(i),1])),{交通:'9007199254740993'}])expect(()=>cacheWeights(value)).toThrow(ReportReadBound);
});
it('new cloud windows use actual inclusive lengths; legacy retains the offset formula',()=>{
 const modern=(from:string,version='v1')=>({status:'published' as const,lineage:{version,coverage:'observed-article-window',rule:'r1'},row:{_cacheWindow:{from,to:'2026-10-12'}}});
 expect(cloudBaseline({status:'legacy',row:{}},{status:'legacy',row:{}},3,7).ratio).toBe(2);
 expect(cloudBaseline(modern('2026-10-10'),modern('2026-10-06'),3,7).ratio).toBe(7/3);
 expect(cloudBaseline(modern('2026-10-10'),modern('2026-10-06','v2'),3,7).status).toBe('incompatible-lineage');
 expect(cloudBaseline(modern('2026-10-10'),{status:'legacy',row:{}},3,7).status).toBe('incompatible-lineage');
 expect(cloudBaseline(modern('2026-10-10'),{status:'pending'},3,7).status).toBe('withheld');expect(cloudBaseline(modern('2026-10-09'),modern('2026-10-06'),3,7).status).toBe('incompatible-window');
});
it('day ranking keeps daily value, period total, missing cells and legacy mean denominator distinct',()=>{
 const r=dayRanking(['2026-10-10','2026-10-11'],new Map([['2026-10-10',{tags_result:'{"交通":20,"新聞":100}',count_videos:2,total_views:100}]]),'tags_result',true,new Set(['新聞']),false);
 expect(r.rows[0]).toMatchObject({dailyValue:20,periodTotal:20,total:20,value:10});expect(r.matrix[0]?.['2026-10-11']).toBeNull();expect(r.metrics[1]).toMatchObject({views:null,videos:null});
});
it('different day vocabulary versions disable cross-day comparison visibly',()=>{
 const rows=new Map([['2026-10-10',{tags_result:'{"交通":20}',_cacheLineage:{version:'a',rule:'r',coverage:'c'}}],['2026-10-11',{tags_result:'{"交通":40}',_cacheLineage:{version:'b',rule:'r',coverage:'c'}}]]);
 const r=dayRanking([...rows.keys()],rows,'tags_result',true,new Set(),false);expect(r.comparable).toBe(false);expect(r.diff).toBe(false);expect(r.rows[0]?.value).toBe(20);expect(r.rows[0]?.periodTotal).toBeNull();
});
it('legacy boolean spellings distinguish disabled diff and reject malformed flags',()=>{for(const value of ['','no','off','false','0'])expect(diffEnabled(value)).toBe(false);for(const value of [undefined,'true','yes','on','1'])expect(diffEnabled(value)).toBe(true);expect(()=>diffEnabled('maybe')).toThrow();});
const url=process.env.TEST_DATABASE_URL?assertTestDatabaseUrl(process.env.TEST_DATABASE_URL):undefined;
describe.skipIf(!url)('cloud/day source contracts with isolated MariaDB',()=>{
 let db:Connection,channelCreated=false;const uid=randomInt(100000000,200000000),tag=String(uid),keyword='CD'+randomUUID().slice(0,20),localStop='停詞'+keyword,version='cloud-test-'+randomUUID(),app=buildApp({databaseUrl:url,dataset:'fixture',clock:()=>new Date('2026-10-12T04:00:00Z')});
 const clear=async()=>{await db.execute('DELETE FROM urt_show_cloud WHERE u_id=?',[uid]);for(const table of ['urt_show_tag_cloud','urt_show_tag_date'])await db.execute('DELETE FROM '+table+' WHERE tagid=?',[tag]);for(const table of ['urt_show_tag_cloud_tag','urt_show_video_tag_date'])await db.execute('DELETE FROM '+table+' WHERE tag=?',[keyword]);await db.execute('DELETE FROM ts_report_cache_lineage WHERE vocabulary_version IN (?,?)',[version,version+'b']);await db.execute('DELETE FROM ts_tag_cache_lineage WHERE selection_key=?',[JSON.stringify([[uid],[],[]])]);};
 const genericLineage=async(days:number,v=version,status='published',table='urt_show_cloud',keys:Record<string,unknown>={u_id:uid,days})=>db.execute("INSERT INTO ts_report_cache_lineage(cache_table,cache_key,vocabulary_version,coverage,rule_version,status,generated_at,unknown_view_videos,window_from,window_to,window_closed) VALUES(?,?,?,'observed-article-window','r1',?,'2026-10-12 12:00:00',0,?,'2026-10-12',0) ON DUPLICATE KEY UPDATE vocabulary_version=VALUES(vocabulary_version),status=VALUES(status)",[table,reportCacheKey(keys),v,status,days===3?'2026-10-10':'2026-10-06']);
 const get=async(path:string)=>{const response=await app.inject('/api/v1'+path);expect(response.statusCode,response.body).toBe(200);return response.json();};
 beforeAll(async()=>{db=await mysql.createConnection({uri:url!,dateStrings:true});await db.execute("INSERT INTO urt_channel(u_id,youtube_id,title,ctime) VALUES(?,?,?,'2026-10-12')",[uid,'UC'+keyword,'雲圖合成頻道']);channelCreated=true;await db.execute("INSERT INTO tags(tag,ctime,mtime,max_count,hours_count,max_hours,no_tag) VALUES(?,'2026-10-12','2026-10-12',1,1,'2026-10-12',1)",[localStop]);});
 beforeEach(async()=>{await clear();for(const [days,words]of [[3,{交通:100,新聞:999,[localStop]:999}],[7,{交通:70}]] as const)await db.execute("INSERT INTO urt_show_cloud(u_id,days,ctime,mtime,keywords_json) VALUES(?,?,'2026-10-12','2026-10-12 12:00:00',?)",[uid,days,JSON.stringify({keywords:words})]);for(const [days,words]of [[3,{}],[7,{交通:60,建設:40}],[30,{}],[90,{}]] as const)await db.execute("INSERT INTO urt_show_tag_cloud(tagid,days,ctime,tags_count,tags_result) VALUES(?,?,'2026-10-12',2,?)",[tag,days,JSON.stringify({tags_result:words})]);for(const [date,words]of [['2026-10-10',{交通:20,新聞:999,[localStop]:999}],['2026-10-11',{交通:40,建設:10}]] as const)await db.execute("INSERT INTO urt_show_tag_date(tagid,the_date,ctime,count_channels,count_videos,total_views,tags_result,tags_video,tags_views) VALUES(?,?,'2026-10-12',2,3,100,?,?,?)",[tag,date,JSON.stringify({result:words}),JSON.stringify({交通:3}),JSON.stringify({交通:100})]);await db.execute("INSERT INTO urt_show_video_tag_date(tag,the_date,ctime,count_channels,count_videos,tags_json) VALUES(?,'2026-10-11','2026-10-12',2,3,'{\"tags_json\":{\"交通\":3}}')",[keyword]);});
 afterAll(async()=>{await app.close();if(db){await clear();await db.execute('DELETE FROM tags WHERE BINARY tag=BINARY ?',[localStop]);if(channelCreated)await db.execute('DELETE FROM urt_channel WHERE u_id=?',[uid]);await db.end();}});
 it('channel default3 unwraps words and applies independent fixed/local exclusions',async()=>{const r=await get(`/channels/${uid}/cloud`);expect(r.meta.coverage.days).toBe(3);expect(r.data.rows).toEqual([{term:'交通',short:100,long:70,score:65}]);expect(r.meta.coverage.shortVocabulary).toBeNull();});
 it('published cloud pair uses actual windows and exposes its vocabulary/rule',async()=>{await genericLineage(3);await genericLineage(7);
  // The two periods may be published an hour apart. Each payload carries its own publication stamp.
  await db.execute("UPDATE ts_report_cache_lineage l JOIN urt_show_cloud c ON c.u_id=? AND c.days=7 SET l.generated_at=?,c.mtime=? WHERE l.cache_table='urt_show_cloud' AND l.cache_key=? AND l.vocabulary_version=?",
   [uid,'2026-10-12 13:00:00','2026-10-12 13:00:00',reportCacheKey({u_id:uid,days:7}),version]);
  const r=await get(`/channels/${uid}/cloud`);expect(r.data.rows[0].score).toBe(70);expect(r.meta.coverage).toMatchObject({divisor:7/3,shortVocabulary:version,shortRule:'r1'});expect(r.data.notes.join(' ')).toContain('2026-10-12 12:00:00');expect(r.data.notes.join(' ')).toContain('2026-10-12 13:00:00');});
 const advancePublication=async(days:number)=>{
  await genericLineage(3);await genericLineage(7);
  await db.execute("UPDATE ts_report_cache_lineage SET generated_at='2026-10-12 14:00:00',unknown_view_videos=9 WHERE cache_table='urt_show_cloud' AND cache_key=? AND vocabulary_version=?",[reportCacheKey({u_id:uid,days}),version]);
 };
 const alignPayload=(days:number)=>db.execute("UPDATE urt_show_cloud SET mtime='2026-10-12 14:00:00' WHERE u_id=? AND days=?",[uid,days]);
 it('legacy channel cloud drops a superseded payload until its publication stamp matches',async()=>{
  await advancePublication(3);
  const route='/api/cloud.php?uid='+uid+'&days=3';
  const legacy=await app.inject(route);
  expect(legacy.statusCode).toBe(200);
  expect(legacy.json().meta).toMatchObject({available:false,mtime:null,cache_window:null});
  expect(legacy.json().result).toEqual({});
  expect(legacy.json().meta).not.toHaveProperty('unknown_view_videos');
  await alignPayload(3);
  const aligned=await app.inject(route);
  expect(aligned.statusCode).toBe(200);
  expect(aligned.json().meta).toMatchObject({available:true,mtime:'2026-10-12 14:00:00',unknown_view_videos:9});
 });
 it.each([3,7])('v1 channel cloud with a superseded %i-day payload keeps only the other period',async days=>{
  await advancePublication(days);
  const route='/channels/'+uid+'/cloud',r=await get(route);
  const stale=days===3?'short':'long',current=days===3?'long':'short';
  expect(r.meta.coverage).toMatchObject({status:days===3?'missing-short':'missing-baseline',divisor:null,
   [stale+'Status']:'missing',[current+'Status']:'published',[stale+'UnknownViewVideos']:0});
  expect(r.data.periods[stale]).toBeNull();
  expect(r.data.periods[current]).not.toBeNull();
  expect(r.data.notes.join(' ')).not.toContain('14:00:00');
  expect(r.data.rows).toEqual([]);
  expect(r.data.sections.map((s:{rows:unknown[]})=>s.rows)).toEqual(days===3?[[],[{term:'交通',weight:70}]]:[[{term:'交通',weight:100}],[]]);
  await alignPayload(days);
  const aligned=await get(route);
  expect(aligned.meta.coverage).toMatchObject({status:'published-comparable',[stale+'UnknownViewVideos']:9});
  expect(aligned.data.rows).toEqual([{term:'交通',short:100,long:70,score:70}]);
 });
 it('incompatible versions or pending baseline show raw evidence without invented relative ranking',async()=>{await genericLineage(3);await genericLineage(7,version+'b');let r=await get(`/channels/${uid}/cloud`);expect(r.data.rows).toEqual([]);expect(r.meta.coverage.status).toBe('incompatible-lineage');expect(r.data.sections[0].rows).toHaveLength(1);await genericLineage(7,version,'pending');r=await get(`/channels/${uid}/cloud`);expect(r.meta.coverage.status).toBe('withheld');expect(r.data.sections[1].rows).toEqual([]);});
 it('only implicit empty category windows can fall back to7 with at least two positive words',async()=>{const implicit=await get(`/tags/${uid}/cloud`);expect(implicit.meta.coverage.days).toBe(7);expect(implicit.data.rows).toHaveLength(2);expect((await get(`/tags/${uid}/cloud?days=3`)).data.rows).toEqual([]);await db.execute("UPDATE urt_show_tag_cloud SET tags_result='{\"交通\":1}' WHERE tagid=? AND days=7",[tag]);expect((await get(`/tags/${uid}/cloud`)).meta.coverage.days).toBe(3);});
 it('implicit tag fallback tries30 after a7day candidate with fewer than two positive words',async()=>{await db.execute("UPDATE urt_show_tag_cloud SET tags_result='{\"獨詞\":1}' WHERE tagid=? AND days=7",[tag]);await db.execute("UPDATE urt_show_tag_cloud SET tags_result='{\"交通\":20,\"建設\":40}' WHERE tagid=? AND days=30",[tag]);const r=await get(`/tags/${uid}/cloud`);expect(r.meta.coverage.days).toBe(30);expect(r.data.rows).toHaveLength(2);});
 it('malformed cloud/day words are explicit and never replace real missing-day totals with zeros',async()=>{await db.execute("UPDATE urt_show_cloud SET keywords_json='broken' WHERE u_id=? AND days=3",[uid]);const cloud=await get(`/channels/${uid}/cloud`);expect(cloud.meta.coverage.status).toBe('malformed-cache');expect(cloud.data.rows).toEqual([]);await db.execute("UPDATE urt_show_tag_date SET tags_result='broken' WHERE tagid=? AND the_date='2026-10-10'",[tag]);const days=await get(`/tags/${uid}/days?from=2026-10-10&to=2026-10-12`);expect(days.meta.coverage.malformedDates).toBe(1);expect(days.data.sections[1].rows[0]).toMatchObject({status:'malformed-terms',videos:3});});
 it('pending baseline remains the primary status even when short weights are malformed',async()=>{await db.execute("UPDATE urt_show_cloud SET keywords_json='broken' WHERE u_id=? AND days=3",[uid]);await genericLineage(7,version,'pending');const r=await get(`/channels/${uid}/cloud`);expect(r.meta.coverage).toMatchObject({status:'withheld',longStatus:'pending'});expect(r.data.rows).toEqual([]);});
 it('latest empty category PK remains authoritative and a missing baseline may switch implicit scope',async()=>{await db.execute("INSERT INTO urt_show_tag_cloud(tagid,days,ctime,tags_count,tags_result) VALUES(?,3,'2026-10-12',2,?)",[tag,JSON.stringify({交通:50,建設:50})]);await db.execute("INSERT INTO urt_show_tag_cloud(tagid,days,ctime,tags_count,tags_result) VALUES(?,3,'2026-10-12',0,'{}')",[tag]);expect((await get(`/tags/${uid}/cloud?days=3`)).data.rows).toEqual([]);await db.execute("DELETE FROM urt_show_tag_cloud WHERE tagid=? AND days=7",[tag]);await db.execute("UPDATE urt_show_tag_cloud SET tags_result=? WHERE tagid=? AND days=30",[JSON.stringify({交通:50,建設:50}),tag]);const r=await get(`/tags/${uid}/cloud`);expect(r.meta.coverage).toMatchObject({days:30,requestedStatus:'missing-baseline'});});
 it('withheld default category sources never silently switch to an older window',async()=>{await genericLineage(3,version,'pending','urt_show_tag_cloud',{tagid:tag,tag_or:null,tag_not:null,days:3});const r=await get(`/tags/${uid}/cloud`);expect(r.meta.coverage).toMatchObject({days:3,requestedStatus:'withheld',requestedShortStatus:'pending'});expect(r.data.rows).toEqual([]);});
 describe('category and keyword cloud publications',()=>{
  const earlier='2026-10-12 10:00:00',later='2026-10-12 11:00:00';
  const publishCloud=async(days:number,stamp:string,unknownVideos:number,word?:string)=>{
   const table=word?'urt_show_tag_cloud_tag':'urt_show_tag_cloud';
   const keys={tagid:word?null:tag,tag_or:null,tag_not:null,days,...(word?{tag:word}:{})};
   await genericLineage(days,version,'published',table,keys);
   await db.execute('UPDATE ts_report_cache_lineage SET generated_at=?,unknown_view_videos=?,window_from=SUBDATE(window_to,?) WHERE cache_table=? AND cache_key=? AND vocabulary_version=?',[stamp,unknownVideos,days-1,table,reportCacheKey(keys),version]);
  };
  const legacyCloud=async(path:string)=>{
   const response=await app.inject('/api/'+path);expect(response.statusCode,response.body).toBe(200);return response.json();
  };
  const categoryCloud=async()=>{
   await db.execute('UPDATE urt_show_tag_cloud SET mtime=?,count_channels=1,count_videos=4,count_tags=12 WHERE tagid=?',[earlier,tag]);
   await db.execute('UPDATE urt_show_tag_cloud SET tags_result=? WHERE tagid=? AND days=3',[JSON.stringify({舊詞:80,建設:50}),tag]);
   await publishCloud(3,later,2);await publishCloud(7,earlier,1);await publishCloud(30,earlier,0);
  };
  const syncCategory=()=>db.execute('UPDATE urt_show_tag_cloud SET mtime=?,count_videos=6,tags_result=? WHERE tagid=? AND days=3',[later,JSON.stringify({交通:100,建設:50}),tag]);
  it('keeps the requested category periods on a publication mismatch despite a usable 7/30 fallback',async()=>{
   await categoryCloud();
   const alternative=await get(`/tags/${uid}/cloud?days=7`);
   expect(alternative.meta.coverage).toMatchObject({status:'published-comparable',days:7,longDays:30});
   expect(alternative.data.rows).toHaveLength(2);
   for(const path of [`/tags/${uid}/cloud`,`/tags/cloud?tagid=${tag}&days=3`]){
    const {meta,data}=await get(path);
    expect(meta.coverage).toMatchObject({requestedDays:3,days:3,longDays:7,status:'missing-short',shortStatus:'missing',longStatus:'published',shortVocabulary:version,shortUnknownViewVideos:0,longUnknownViewVideos:1,divisor:null,derived:null});
    expect(data.rows).toEqual([]);expect(data.words).toEqual([]);expect(data.periods.short).toBeNull();
    expect(data.sections[0].rows).toEqual([]);expect(data.sections[1].rows).toEqual([{term:'交通',weight:60},{term:'建設',weight:40}]);
   }
   await syncCategory();
   const {meta,data}=await get(`/tags/${uid}/cloud`);
   expect(meta.coverage).toMatchObject({status:'published-comparable',days:3,longDays:7,divisor:7/3,shortUnknownViewVideos:2,longUnknownViewVideos:1,derived:null});
   expect(data.rows).toEqual([{term:'交通',short:100,long:60,score:74.286},{term:'建設',short:50,long:40,score:32.857}]);
   expect(data.periods).toMatchObject({short:{observedUntil:'2026-10-12T03:00:00.000Z'},long:{observedUntil:'2026-10-12T02:00:00.000Z'}});
  });
  it('stops at a mismatched fallback publication even when the requested pair is synchronized',async()=>{
   await categoryCloud();const path=`/tags/${uid}/cloud`;
   await db.execute("UPDATE urt_show_tag_cloud SET mtime=?,tags_result='{}' WHERE tagid=? AND days=3",[later,tag]);
   expect((await get(path)).meta.coverage).toMatchObject({requestedDays:3,days:7,longDays:30});
   await publishCloud(30,later,3);
   const {meta,data}=await get(path);
   expect(meta.coverage).toMatchObject({days:3,longDays:7,status:'published-comparable',derived:null});
   expect(data.rows).toEqual([]);expect(data.words).toEqual([]);
  });
  it.each(['tags_day','tags_video'])('legacy %s hides mismatched category weights, counts and observation time until synchronized',async name=>{
   await categoryCloud();const path=`${name}.php?tagid=${tag}`,stale=await legacyCloud(path);
   expect(stale.result).toEqual({});expect(stale.meta).not.toHaveProperty('unknown_view_videos');
   expect(stale.meta).toMatchObject({available:false,mtime:null,cache_window:null,counts:{channels:0,videos:0,tags:0,tags_count:0}});
   await syncCategory();const fresh=await legacyCloud(path);
   expect(fresh.result).toEqual({交通:100,建設:50});
   expect(fresh.meta).toMatchObject({available:true,mtime:later,cache_window:{observedUntil:later},counts:{videos:6},unknown_view_videos:2});
  });
  const keywordCloud=async()=>{
   for(const days of [7,30]){
    await db.execute('INSERT INTO urt_show_tag_cloud_tag(tag,days,ctime,mtime,count_channels,count_videos,count_tags,tags_count,tags_result,videos_json) VALUES(?,?,?,?,1,4,12,1,?,?)',[keyword,days,earlier,earlier,JSON.stringify({交通:days===7?80:120}),JSON.stringify({old:4})]);
    await publishCloud(days,days===7?later:earlier,days===7?2:1,keyword);
   }
  };
  const syncKeyword=()=>db.execute('UPDATE urt_show_tag_cloud_tag SET mtime=?,count_videos=6,tags_result=?,videos_json=? WHERE tag=? AND days=7',[later,JSON.stringify({交通:100}),JSON.stringify({fresh:6}),keyword]);
  it('checks each keyword period independently and never derives a replacement for mismatched weights',async()=>{
   await keywordCloud();const path=`/keywords/${keyword}/cloud`,stale=await get(path);
   expect(stale.meta.coverage).toMatchObject({days:7,longDays:30,status:'missing-short',shortStatus:'missing',longStatus:'published',shortVocabulary:version,shortUnknownViewVideos:0,longUnknownViewVideos:1,divisor:null,derived:null});
   expect(stale.data.rows).toEqual([]);expect(stale.data.words).toEqual([]);expect(stale.data.periods.short).toBeNull();
   expect(stale.data.sections[0].rows).toEqual([]);expect(stale.data.sections[1].rows).toEqual([{term:'交通',weight:120}]);
   await syncKeyword();const fresh=await get(path);
   expect(fresh.meta.coverage).toMatchObject({status:'published-comparable',divisor:30/7,shortUnknownViewVideos:2,longUnknownViewVideos:1,derived:null});
   expect(fresh.data.rows).toEqual([{term:'交通',short:100,long:120,score:72}]);
   await publishCloud(30,later,3,keyword);const changed=await get(path);
   expect(changed.meta.coverage).toMatchObject({status:'missing-baseline',shortStatus:'published',longStatus:'missing',shortUnknownViewVideos:2,longUnknownViewVideos:0,divisor:null,derived:null});
   expect(changed.data.rows).toEqual([]);expect(changed.data.words).toEqual([]);expect(changed.data.periods.long).toBeNull();
   expect(changed.data.sections[0].rows).toEqual([{term:'交通',weight:100}]);expect(changed.data.sections[1].rows).toEqual([]);
  });
  it('legacy keyword clouds hide mismatched videos as well as weights and counts until synchronized',async()=>{
   await keywordCloud();const path=`tag_tags_days.php?tag=${keyword}&days=7`,stale=await legacyCloud(path);
   expect(stale.result).toEqual({});expect(stale.videos).toEqual([]);expect(stale.meta).not.toHaveProperty('unknown_view_videos');
   expect(stale).toMatchObject({meta:{available:false},time:null,count_channels:0,count_videos:0,count_tags:0,tags_count:0});
   await syncKeyword();const fresh=await legacyCloud(path);
   expect(fresh.result).toEqual({交通:100});expect(fresh.videos).toEqual({fresh:6});
   expect(fresh).toMatchObject({time:later,count_videos:6,meta:{available:true,unknown_view_videos:2}});
  });
 });
 it('a blocked daily publication has a distinct withheld cell rather than a missing-cache label',async()=>{await db.execute("INSERT INTO ts_tag_cache_lineage(selection_key,the_date,vocabulary_version,coverage,rule_version,status,generated_at,unknown_view_videos) VALUES(?,'2026-10-10',?,'observed-article-window','r1','pending','2026-10-12',0)",[JSON.stringify([[uid],[],[]]),version]);const r=await get(`/tags/${uid}/days?from=2026-10-10&to=2026-10-12`);expect(r.data.sections[1].rows[0]).toMatchObject({status:'withheld',views:null});expect(r.data.sections[1].rows[2].status).toBe('unavailable');});
 it('empty/null legacy payloads remain empty observations and duplicate category selectors remain canonical',async()=>{await db.execute("UPDATE urt_show_tag_date SET tags_result=' null ' WHERE tagid=? AND the_date='2026-10-10'",[tag]);const r=await get(`/tags/${uid}/days?tagid=${tag},${tag}&from=2026-10-10&to=2026-10-11`);expect(r.meta.coverage.appliedDiff).toBe(true);expect(r.meta.coverage.malformedDates).toBe(0);expect(r.data.rows.find((v:any)=>v.term==='交通').value).toBe(20);expect((await get(`/tags/${uid}/cloud?tagid=${tag},${tag}`)).meta.coverage.days).toBe(7);});
 it('day matrix retains missing day, period totals, actual daily metrics and default eight-date span',async()=>{const r=await get(`/tags/${uid}/days?from=2026-10-10&to=2026-10-12`);expect(r.data.rows.find((v:any)=>v.date==='2026-10-10')).toMatchObject({term:'交通',dailyValue:20,periodTotal:60,value:0});expect(r.data.sections[0].rows[0]['2026-10-12']).toBeNull();expect(r.data.sections[1].rows[2]).toMatchObject({videos:null,views:null,status:'unavailable'});expect(r.data.rows.some((v:any)=>v.term==='新聞'||v.term===localStop)).toBe(false);expect((await get(`/tags/${uid}/days`)).meta.coverage.requestedDates).toBe(8);expect((await get(`/tags/${uid}/days?days=3&from=&to=`)).meta.coverage.requestedDates).toBe(4);});
 it('latest daily row alone is ranked and tags_view alias reads cumulative views',async()=>{await db.execute("INSERT INTO urt_show_tag_date(tagid,the_date,ctime,tags_result) VALUES(?,'2026-10-11','2026-10-12','{\"交通\":70}')",[tag]);const r=await get(`/tags/${uid}/days?from=2026-10-10&to=2026-10-11&diff=0`);expect(r.data.rows.find((v:any)=>v.date==='2026-10-11').dailyValue).toBe(70);const views=await get(`/tags/${uid}/days?from=2026-10-10&to=2026-10-10&type=tags_view&diff=0`);expect(views.data.rows[0].dailyValue).toBe(100);});
 it('keyword daily metrics never invent views and views aliases are rejected',async()=>{const r=await get(`/keywords/${keyword}/days?from=2026-10-11&to=2026-10-12&diff=0`);expect(r.data.sections[1].rows[0]).toMatchObject({videos:3,channels:2,views:null});for(const type of ['tags_views','tags_view'])expect((await app.inject(`/api/v1/keywords/${keyword}/days?type=${type}`)).statusCode).toBe(400);});
});
