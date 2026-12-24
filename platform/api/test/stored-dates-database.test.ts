import {beforeAll,afterAll,describe,it,expect} from 'vitest';
import mysql from 'mysql2/promise';
import {assertTestDatabaseUrl} from '../../shared/test-database.js';
import {buildApp} from '../src/app.js';
const url=process.env.TEST_DATABASE_URL?assertTestDatabaseUrl(process.env.TEST_DATABASE_URL):undefined;
describe.skipIf(!url)('stored dates of reports without a value (MariaDB)',()=>{
 const tag='98761',app=buildApp({databaseUrl:url,dataset:'fixture'}),inserted:number[]=[];let db:mysql.Connection;
 const report=async(path:string)=>{const r=await app.inject('/api/v1'+path);expect(r.statusCode,r.body).toBe(200);return r.json().data;};
 beforeAll(async()=>{db=await mysql.createConnection(url!);
  for(const [date,tagid,or,words,views] of [
   ['2019-03-02',tag,'','{"交通":3}',12],['2019-05-20',tag,'','{"交通":4}',15],
   // Empty maps, unknown totals and other category scopes are not records of this report.
   ['2019-01-01',tag,'','{}',null],['2019-12-31',tag,'','[]',null],['2020-01-01',tag,'98762','{"交通":9}',90],
  ] as const){const [r]=await db.execute<mysql.ResultSetHeader>('INSERT INTO urt_show_tag_date(ctime,mtime,the_date,tagid,tag_or,tag_not,total_views,tags_views) VALUES(?,?,?,?,?,?,?,?)',['2020-02-21 12:00:00','2020-02-21 12:00:00',date,tagid,or,'',views,words]);inserted.push(r.insertId);}
 });
 afterAll(async()=>{await app.close();for(const pk of inserted)await db.execute('DELETE FROM urt_show_tag_date WHERE pk=?',[pk]);await db.end();});
 it('gives the first and last stored date for exactly the same categories and metric',async()=>{
  const period='from=2018-03-01&to=2018-03-08',stored={from:'2019-03-02',to:'2019-05-20'};
  expect((await report(`/tags/${tag}/trends?${period}`)).storedDates).toEqual(stored);
  expect((await report(`/tags/compare?tagid=${tag}&tags=${encodeURIComponent('交通')}&${period}`)).storedDates).toEqual(stored);
 });
 it('says that nothing is stored for a metric or scope without a record',async()=>{
  const none={from:null,to:null};
  expect((await report(`/tags/${tag}/trends?from=2018-03-01&to=2018-03-08&type=count_videos`)).storedDates).toEqual(none);
  expect((await report('/tags/compare?tagid=98763&from=2018-03-01&to=2018-03-08')).storedDates).toEqual(none);
 });
 it('is absent as soon as the period has a value',async()=>{
  expect(await report(`/tags/${tag}/trends?from=2019-03-02&to=2019-03-04`)).not.toHaveProperty('storedDates');
 });
 it('answers for election and daily live reports from their own tables',async()=>{
  const [[mayor]]=await db.query<mysql.RowDataPacket[]>("SELECT DATE_FORMAT(MIN(the_date),'%Y-%m-%d') AS first,DATE_FORMAT(MAX(the_date),'%Y-%m-%d') AS last FROM urt_show_tag_date WHERE tagid IN ('3','4','5','6') AND COALESCE(tag_or,'')='' AND COALESCE(tag_not,'')='' AND OCTET_LENGTH(tags_views)>2");
  expect((await report('/mayor?from=2001-01-01&to=2001-01-08&type=views')).storedDates).toEqual({from:mayor!.first,to:mayor!.last});
  const live=(await report('/live/trends/daily?from=2022-12-01&to=2022-12-03')).storedDates;
  expect(live).toEqual({from:live.from,to:live.to});expect(live.from===null).toBe(live.to===null);
 });
});
