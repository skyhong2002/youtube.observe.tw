import {it,expect} from 'vitest';
import Fastify from 'fastify';
import {MySqlDialect} from 'drizzle-orm/mysql-core';
import type {SQL} from 'drizzle-orm';
import {registerAuth} from '../src/auth/index.js';
import {AuthStoreFailure} from '../src/auth/store.js';
import {accountActivity,channelStatus,editorialKind,registerManage,type ActivityStore} from '../src/manage/routes.js';
import type {Reader,Row} from '../src/db/client.js';
import {withChannelUploads} from '../../shared/manage-contracts.js';
import {authEnv,memoryAuthStore} from './auth-fixture.js';
const now=new Date('2026-10-17T04:00:00Z'),dialect=new MySqlDialect();
const cookie=(headers:Record<string,any>,name:string)=>{const values=headers['set-cookie'];return(Array.isArray(values)?values:[values]).find((v:string)=>v?.startsWith(name+'='))?.split(';')[0] as string;};
function fakeReader(tables:Record<string,Row[]>):Reader&{queries:string[]}{const queries:string[]=[];return {queries,close:async()=>{},rows:async<T extends Row>(query:SQL)=>{const text=dialect.sqlToQuery(query).sql;queries.push(text);const key=Object.keys(tables).find(k=>text.includes(k));return (key?tables[key]:[]) as T[];}};}
async function setup(reader:Reader,store:ActivityStore|null){
 let person={sub:'admin',email:'admin@example.test',name:'Admin',picture:null};const data=memoryAuthStore(),app=Fastify({logger:false});
 const auth=await registerAuth(app,{env:authEnv,store:data.store,provider:{authenticate:async()=>person},clock:()=>now});await registerManage(app,auth,{store,reader,clock:()=>now});
 const login=async()=>{const r=await app.inject('/auth/google?next=/manage'),url=new URL(r.headers.location!),cb=await app.inject({url:'/auth/google/callback?state='+url.searchParams.get('state')+'&code=x',headers:{cookie:cookie(r.headers,'yt_dev_oauth')}});return cookie(cb.headers,'yt_dev_session');};
 const admin=await login();person={sub:'reader',email:'reader@example.test',name:'Reader',picture:null};const reader2=await login();
 return {app,admin,reader:reader2,data};
}
it('groups account activity per user and keeps logins out of the last-action time',()=>{
 const rows=accountActivity({follows:[{id:'1',n:'3',at:'2026-10-10 01:00:00.000'}],saves:[{id:2,n:1,at:'2026-10-11 01:00:00.000'}],apiKeys:[{id:1,n:'1',at:'2026-10-12 02:00:00.000'}],feeds:[{id:1,at:'2026-10-01 00:00:00.000'}],sessions:[{id:2,n:'2'}],roles:[{id:1,n:1,at:'2026-10-09 00:00:00.000'}],editorial:[{id:'1',action:'create',n:2,at:'2026-10-13 00:00:00.000'},{id:'1',action:'rename',n:1,at:'2026-10-08 00:00:00.000'},{id:'1',action:'candidate.submit',n:1},{id:'2',action:'candidate.approve',n:4},{id:'x',action:'create',n:9}],keywordReviews:[{id:'2',n:3,at:'2026-10-14 00:00:00.000'}]});
 expect(rows).toEqual([
  {userId:1,follows:3,saves:0,apiKeys:1,feed:true,sessions:0,editorial:{event:3,nomination:1,decision:0},keywordReviews:0,roleChanges:1,lastActiveAt:'2026-10-13T00:00:00.000Z'},
  {userId:2,follows:0,saves:1,apiKeys:0,feed:false,sessions:2,editorial:{event:0,nomination:0,decision:4},keywordReviews:3,roleChanges:0,lastActiveAt:'2026-10-14T00:00:00.000Z'},
 ]);
 expect(['candidate.reject','candidate.adopt'].map(editorialKind)).toEqual(['decision','decision']);expect(['merge','split','refresh'].map(editorialKind)).toEqual(['event','event','event']);
});
it('channel status prefers archived, then never collected, stale statistics and quiet uploads',()=>{
 const recent='2026-10-16T00:00:00.000Z';
 expect(channelStatus({archived:true,latestVideoAt:recent,statsAt:recent},now)).toBe('archived');
 expect(channelStatus({archived:false,latestVideoAt:null,statsAt:recent},now)).toBe('empty');
 expect(channelStatus({archived:false,latestVideoAt:recent,statsAt:'2026-10-13T00:00:00.000Z'},now)).toBe('stale');
 expect(channelStatus({archived:false,latestVideoAt:'2026-09-01T00:00:00.000Z',statsAt:recent},now)).toBe('quiet');
 expect(channelStatus({archived:false,latestVideoAt:recent,statsAt:recent},now)).toBe('active');
});
it('admin overview routes are session-admin only and list archived channels with Taipei times',async()=>{
 const reader=fakeReader({
  'FROM urt_channel c':[{u_id:7,youtube_id:'UCaaaaaaaaaaaaaaaaaaaaaa',title:'甲台',flag_del:null,ctime:'2020-01-01 08:00:00',stime:'2026-10-17 10:00:00',subscriberCount:'1200',videoCount:'50',tags:'[3][12]'},{u_id:8,youtube_id:'UCbbbbbbbbbbbbbbbbbbbbbb',title:'乙台',flag_del:1,ctime:null,stime:null,subscriberCount:null,videoCount:null,tags:null}],
  'MAX(publishedAt)':[{u_id:7,latest:'2026-10-16 20:00:00'},{u_id:8,latest:'2025-01-01 00:00:00'}],
  'COUNT(*) AS n FROM urt_video':[{u_id:7,n:'4'}],
  'FROM urt_tag':[{tag_id:3,tag_name:'泛藍',del_flag:null},{tag_id:12,tag_name:'電視台',del_flag:0},{tag_id:99,tag_name:'沒用到',del_flag:null},{tag_id:98,tag_name:'已停用',del_flag:1}],
 });
 const store:ActivityStore={activity:async()=>[{userId:1,follows:1,saves:0,apiKeys:0,feed:false,sessions:1,editorial:{event:0,nomination:0,decision:0},keywordReviews:0,roleChanges:0,lastActiveAt:null}],close:async()=>{}};
 const s=await setup(reader,store);try{
  for(const url of ['/auth/admin/user-activity','/auth/admin/channels','/auth/admin/channels?view=directory','/auth/admin/channels?view=uploads','/auth/admin/content?source=UCabcdefghijklmnopqrstuv']){
   expect((await s.app.inject(url)).statusCode).toBe(401);
   expect((await s.app.inject({url,headers:{cookie:s.reader}})).json()).toEqual({error:{code:'ADMIN_REQUIRED'}});
   expect((await s.app.inject({url,headers:{cookie:s.admin,authorization:'Bearer x'}})).statusCode).toBe(401);
  }
  const activity=await s.app.inject({url:'/auth/admin/user-activity',headers:{cookie:s.admin}});expect(activity.headers['cache-control']).toBe('private, no-store');expect(activity.json()).toMatchObject({activity:[{userId:1,follows:1}],generatedAt:now.toISOString()});
  const list=(await s.app.inject({url:'/auth/admin/channels',headers:{cookie:s.admin}})).json();
  const directory=await s.app.inject({url:'/auth/admin/channels?view=directory',headers:{cookie:s.admin}});
  const uploads=await s.app.inject({url:'/auth/admin/channels?view=uploads',headers:{cookie:s.admin}});
  for(const result of [directory,uploads])expect(result.headers['cache-control']).toBe('private, no-store');
  expect(directory.json().channels).toMatchObject([{channelId:7,archived:false},{channelId:8,archived:true}]);
  expect(directory.json().channels[0]).not.toHaveProperty('weekVideos');
  expect(withChannelUploads(directory.json(),uploads.json())).toEqual(list);
  // The editor offers every live category, including one nobody uses yet, but not a retired one.
  expect(list.tags).toEqual([{id:3,name:'泛藍'},{id:12,name:'電視台'},{id:99,name:'沒用到'}]);
  expect(list.channels).toMatchObject([
   {channelId:7,channelTitle:'甲台',status:'active',tags:[3,12],subscribers:1200,videos:50,weekVideos:4,latestVideoAt:'2026-10-16T12:00:00.000Z',statsAt:'2026-10-17T02:00:00.000Z',addedAt:'2020-01-01T00:00:00.000Z'},
   {channelId:8,channelTitle:'乙台',status:'archived',tags:[],subscribers:null,weekVideos:0,statsAt:null},
  ]);
  expect(reader.queries.find(q=>q.includes('COUNT(*) AS n FROM urt_video'))).toContain('publishedAt>=?');
 }finally{await s.app.close();}
});
it('keeps the bookmarklet directory usable when video history times out',async()=>{
 const source=fakeReader({'FROM urt_channel c':[{u_id:7,title:'甲台',tags:'[3]'}],'FROM urt_tag':[{tag_id:3,tag_name:'直播'}]});
 let scans=0;
 const reader:Reader={close:source.close,async rows(query){
  if(dialect.sqlToQuery(query).sql.includes('FROM urt_video')){
   scans++;
   throw Object.assign(new Error('secret sql'),{code:'ER_STATEMENT_TIMEOUT'});
  }
  return source.rows(query);
 }};
 const s=await setup(reader,null);
 try{
  const get=(view:string)=>s.app.inject({url:'/auth/admin/channels?view='+view,headers:{cookie:s.admin}});
  expect((await get('unknown')).statusCode).toBe(400);
  expect((await get('directory&view=uploads')).statusCode).toBe(400);
  expect((await get('directory')).json()).toMatchObject({channels:[{channelId:7,tags:[3]}],tags:[{id:3,name:'直播'}]});
  expect(scans).toBe(0);
  const failed=await get('uploads');
  expect(failed.statusCode).toBe(503);
  expect(failed.json()).toEqual({error:{code:'ACCOUNT_UNAVAILABLE'}});
  expect(scans).toBeGreaterThan(0);
  expect((await get('directory')).statusCode).toBe(200);
 }finally{await s.app.close();}
});
it('a missing activity store or failing source reads answer 503 without detail',async()=>{
 const failing:Reader={close:async()=>{},rows:async()=>{throw Object.assign(new Error('secret sql'),{code:'ER_TABLEACCESS_DENIED_ERROR'});}};
 const s=await setup(failing,null);try{
  expect((await s.app.inject({url:'/auth/admin/user-activity',headers:{cookie:s.admin}})).statusCode).toBe(503);
  const r=await s.app.inject({url:'/auth/admin/channels',headers:{cookie:s.admin}});expect(r.statusCode).toBe(503);expect(r.body).not.toContain('secret');
 }finally{await s.app.close();}
});
it('a failing login store answers 503, not 500',async()=>{
 const s=await setup(fakeReader({}),null);try{
  s.data.store.sessionUser=async()=>{throw new AuthStoreFailure();};
  for(const url of ['/auth/admin/user-activity','/auth/admin/channels','/auth/admin/channels?view=directory','/auth/admin/channels?view=uploads','/auth/admin/content?source=UCabcdefghijklmnopqrstuv']){const r=await s.app.inject({url,headers:{cookie:s.admin}});expect(r.statusCode).toBe(503);expect(r.json()).toEqual({error:{code:'ACCOUNT_UNAVAILABLE'}});}
 }finally{await s.app.close();}
});

it('content lookup rejects malformed queries before source reads and preserves private response headers',async()=>{
 const r=fakeReader({});const s=await setup(r,null);try{
  for(const query of ['q=a','q=abc&kind=all','source=https%3A%2F%2Fevil.test','q=abc&q=def'])expect((await s.app.inject({url:'/auth/admin/content?'+query,headers:{cookie:s.admin}})).statusCode).toBe(400);
  expect(r.queries).toHaveLength(0);
  const response=await s.app.inject({url:'/auth/admin/content?source=https%3A%2F%2Fyoutu.be%2Fabcdefghijk',headers:{cookie:s.admin}});
  expect(response.statusCode).toBe(200);expect(response.headers['cache-control']).toBe('private, no-store');
  expect(response.json()).toMatchObject({videoId:'abcdefghijk',video:null,live:null,channel:null,matches:[]});
 }finally{await s.app.close();}
});
it('content lookup bounds administrator search frequency',async()=>{
 const s=await setup(fakeReader({}),null);try{
  for(let i=0;i<60;i++)expect((await s.app.inject({url:'/auth/admin/content?q=music',headers:{cookie:s.admin}})).statusCode).toBe(200);
  const response=await s.app.inject({url:'/auth/admin/content?q=music',headers:{cookie:s.admin}});
  expect(response.statusCode).toBe(429);expect(response.headers['retry-after']).toBe('60');
 }finally{await s.app.close();}
});
it('summarizes the Pacific-day YouTube quota per key without exposing keys, admin only',async()=>{
 const {quotaStatus,quotaConfig,pacificReset}=await import('../src/manage/youtube-quota.js');
 const at=new Date('2026-12-10T18:00:00Z'),config=quotaConfig({INGESTION_YOUTUBE_DAILY_QUOTA_BUDGET:'19000',INGESTION_YOUTUBE_KEY_QUOTA_BUDGET:'9500',YOUTUBE_KEY_LABELS:'7b37525372f9:meta3,f4e010e0bb86:正式機,bad:x,AIzaNOTAKEY:y'});
 expect([...config.labels]).toEqual([['7b37525372f9','meta3'],['f4e010e0bb86','正式機']]);
 const status=quotaStatus([
  {provider:'youtube_data_api_v3',d:'2026-12-09',consumed_units:'8913',reserved_units:'0',google_exhausted_at:null},
  {provider:'youtube_data_api_v3',d:'2026-12-10',consumed_units:'3800',reserved_units:'4',google_exhausted_at:null},
  {provider:'youtube_data_api_v3_comments',d:'2026-12-10',consumed_units:'120',reserved_units:'0',google_exhausted_at:null},
  {provider:'youtube_data_api_v3:key:f4e010e0bb86',d:'2026-12-10',consumed_units:'3790',reserved_units:'0',google_exhausted_at:null},
  {provider:'youtube_data_api_v3:key:abcdefabcdef',d:'2026-12-10',consumed_units:'7',reserved_units:'0',google_exhausted_at:'2026-12-10 17:00:00'},
 ],config,at);
 expect(status).toMatchObject({quotaDate:'2026-12-10',resetsAt:'2026-12-11T08:00:00.000Z',shared:{used:3804,limit:19000,exhausted:false},comments:{used:120,limit:600}});
 expect(status.keys).toEqual([{fingerprint:'7b37525372f9',label:'meta3',used:0,limit:9500,exhausted:false},{fingerprint:'f4e010e0bb86',label:'正式機',used:3790,limit:9500,exhausted:false},{fingerprint:'abcdefabcdef',label:null,used:7,limit:9500,exhausted:true}]);
 expect(status.days.map(d=>[d.date,d.used])).toEqual([['2026-12-10',3804],['2026-12-09',8913]]);
 expect(pacificReset(new Date('2026-07-01T12:00:00Z')).toISOString()).toBe('2026-07-02T07:00:00.000Z');
 expect(quotaConfig({}).daily).toBe(9000);expect(quotaConfig({}).perKey).toBeNull();
 const reader=fakeReader({'ingestion_youtube_quota_daily':[{provider:'youtube_data_api_v3',d:'2026-10-16',consumed_units:'5',reserved_units:'0',google_exhausted_at:null}]});
 const {app,admin,reader:plain}=await setup(reader,null);
 expect((await app.inject('/auth/admin/youtube-quota')).statusCode).toBe(401);
 expect((await app.inject({url:'/auth/admin/youtube-quota',headers:{cookie:plain}})).statusCode).toBe(403);
 const ok=await app.inject({url:'/auth/admin/youtube-quota',headers:{cookie:admin}});expect(ok.statusCode).toBe(200);expect(ok.json().shared.used).toBe(5);
 expect(reader.queries.at(-1)).toContain('ingestion_youtube_quota_daily');await app.close();
});
