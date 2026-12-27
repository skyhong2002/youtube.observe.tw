import {it,expect} from 'vitest';
import {MySqlDialect} from 'drizzle-orm/mysql-core';
import type {Connection} from 'mysql2/promise';
import type {Reader} from '../src/db/client.js';
import {buildApp} from '../src/app.js';
import {planAi} from '../../ai/src/planner.js';
import {normalizeInput} from '../../ai/src/contracts.js';
import {DataSourceUnavailable} from '../src/db/client.js';
import {CHECKED_CHANNELS} from '../src/reports/prompt-source-checks.js';
import {PUBLIC_ENDPOINTS} from '../src/public-api/catalog.js';
import {responseValidator} from '../../tools/check-openapi.js';
import type {PromptSourceCheck,PromptSourceChecks} from '../src/contracts.js';
const dialect=new MySqlDialect();
const ids=(n:number,seed:string)=>Array.from({length:n},(_,i)=>`${seed}${String(i).padStart(11-seed.length,'0')}`);
const event=(name:string,videos:number,extra:Record<string,unknown>={})=>({事件:name,描述:` ${name}描述 `,關鍵字:['預算',' ','核能'],videoId:ids(videos,'V'+name.codePointAt(0)!.toString(36)),...extra});
const source=[
 {pk:9,u_id:15,title:'少台',result_json:JSON.stringify([event('甲',2)])},
 {pk:8,u_id:7,title:'多台',result_json:JSON.stringify({events:[event('乙',3),event('丙',1),event('丁',2,{關鍵字:'能源'})]})},
 {pk:7,u_id:20,title:'單則台',result_json:JSON.stringify([event('戊',1)])},
 {pk:6,u_id:21,title:'同名台',result_json:JSON.stringify([event('己',2)])},
 {pk:5,u_id:22,title:'同名台',result_json:JSON.stringify([event('庚',2)])},
 {pk:4,u_id:23,title:null,result_json:JSON.stringify([event('辛',2)])},
 {pk:3,u_id:24,title:'壞台',result_json:'broken'},
 {pk:2,u_id:25,title:'平台',result_json:JSON.stringify([event('壬',2)])},
];
/** One aggregated row per channel, as the check query returns it (MariaDB sums arrive as strings). */
const record=(u_id:number,title:string|null,[period,type,producer,active]:number[],extra:Record<string,unknown>={})=>({u_id,title,period_records:period,type_records:String(type),producer_records:String(producer),active_records:String(active),data_types:'oneday',...extra});
const isCheck=(sql:string)=>sql.includes('AS active_records');
function fixture(rows=source,records:Record<string,unknown>[]|Error=[]){
 const statements:{sql:string;params:unknown[]}[]=[];
 const query=(sql:string,params:unknown[])=>{
  statements.push({sql,params});
  if(sql.includes('SELECT u_id,LEFT(title,256) AS title,flag_del FROM urt_channel'))return [{title:'合成頻道'}];
  if(sql.includes('MAX(a.date_from)'))return [{date:'2038-04-03 00:00:00'}];
  if(sql.includes('MAX(publishedAt)'))return [{date:'2038-04-02 12:00:00'}];
  if(isCheck(sql)){if(records instanceof Error)throw records;return records;}
  if(sql.includes('COUNT('))return [{n:new Set(rows.map(r=>r.u_id)).size}];
  if(sql.includes('SELECT a.pk'))return rows.slice(0,Number(params.at(-1)));
  if(sql.includes('SELECT v.pk'))return [];
  throw new Error('Unexpected query');
 };
 const reader={rows:async(q:any)=>{const s=dialect.sqlToQuery(q);return query(s.sql,s.params);},close:async()=>{}} as Reader;
 return {statements,query,app:buildApp({reader,clock:()=>new Date('2038-04-05T01:00:00Z')})};
}
it('daily preview lists each prompt media with its events and the read media it left out, without changing the planner prompt',async()=>{
 const f=fixture();try{
  const r=await f.app.inject('/api/v1/ai/days/2038-04-01/prompt');expect(r.statusCode,r.body).toBe(200);const data=r.json().data;
  expect(data.media.map((m:any)=>[m.title,m.channelId,m.sourcePk,m.videoCount])).toEqual([['多台',7,'8',5],['少台',15,'9',2],['平台',25,'2',2]]);
  expect(data.media[0].events).toEqual([{event:'乙',description:'乙描述',videoCount:3,keywords:['預算','核能']},{event:'丁',description:'丁描述',videoCount:2,keywords:['能源']}]);
  expect(data.omittedMedia).toEqual([
   {channelId:20,title:'單則台',sourcePk:'7',reason:'no_qualifying_events'},{channelId:21,title:'同名台',sourcePk:'6',reason:'duplicate_title'},{channelId:22,title:'同名台',sourcePk:'5',reason:'duplicate_title'},
   {channelId:23,title:null,sourcePk:'4',reason:'missing_title'},{channelId:24,title:'壞台',sourcePk:'3',reason:'invalid_result'},
  ]);
  expect(data.omitted).toBe(data.omittedMedia.length);
  const statements=[...f.statements];f.statements.length=0;
  const plan=await planAi({query:async(sql:string,params:unknown[])=>[f.query(sql,params),[]]} as unknown as Pick<Connection,'query'>,{kind:'daily',from:'2038-04-01 00:00:00',to:'2038-04-01 23:59:59',dataType:'oneday',userToken:'CLI',condition:'all'});
  // The planner's own queries are unchanged; one aggregated read follows them, without any summary text.
  expect(statements.slice(0,-1)).toEqual(f.statements);expect(isCheck(statements.at(-1)!.sql)).toBe(true);expect(statements.at(-1)!.sql).not.toContain('result_json');expect(statements.at(-1)!.params.at(-1)).toBe(CHECKED_CHANNELS+1);
  expect(data.prompt).toBe(plan.prompt);expect(data.sourceCount).toBe(plan.sourceCount);
  // 「全部」 keeps finance/world channels: no taxonomy clause on the source read.
  expect(statements.every(s=>!s.sql.includes('urt_count'))).toBe(true);
  const green=(await f.app.inject('/api/v1/ai/days/2038-04-01/green/prompt')).json().data;expect(green.media.find((m:any)=>m.title==='單則台')?.videoCount).toBe(1);
 }finally{await f.app.close();}
});
it('media beyond the source cap are counted as omitted but only read media are listed',async()=>{
 const f=fixture();try{const data=(await f.app.inject('/api/v1/ai/days/2038-04-01/prompt?limit=2')).json().data;
  expect(data.blocked).toBe('daily_source_cap_exceeded');expect(data.media.map((m:any)=>m.title)).toEqual(['多台','少台']);expect(data.omittedMedia).toEqual([]);expect(data.omitted).toBe(6);
 }finally{await f.app.close();}
});
it('from/to previews a custom period of complete Taipei days, bounded and validated before reads',async()=>{
 const f=fixture();try{
  const r=await f.app.inject('/api/v1/ai/days/prompt?from=2038-04-01&to=2038-04-07&type=week&condition=blue');expect(r.statusCode,r.body).toBe(200);const data=r.json().data;
  expect(data.period).toEqual({from:'2038-03-31T16:00:00.000Z',to:'2038-04-07T15:59:59.000Z'});expect(data.title).toBe('2038-04-01 – 2038-04-07 彙整提示詞預覽');
  const read=f.statements.find(s=>s.sql.includes('SELECT a.pk'))!;expect(read.params.slice(0,4)).toEqual(['2038-04-01 00:00:00','2038-04-07 23:59:59','week','CLI']);
  expect(f.statements.some(s=>s.sql.includes('MAX(a.date_from)'))).toBe(false);expect(data.media.length).toBeGreaterThan(0);
  f.statements.length=0;
  for(const query of ['from=2038-04-02&to=2038-04-01','from=2038-04-01&to=2038-05-02','from=2038-04-01 00:00:00&to=2038-04-02','from=2038-04-01&to=2038-04-02&date=2038-04-01'])expect((await f.app.inject('/api/v1/ai/days/prompt?'+encodeURI(query))).statusCode,query).toBe(400);
  expect((await f.app.inject('/api/v1/ai/days/2038-04-01/prompt?from=2038-04-01&to=2038-04-02')).statusCode).toBe(400);
  expect(f.statements).toHaveLength(0);
  expect((await f.app.inject('/api/v1/ai/days/prompt?from=2038-04-01&to=2038-05-01')).statusCode).toBe(200);
 }finally{await f.app.close();}
});
it('generation inputs still require one complete day and channel previews keep their shape',async()=>{
 const multi={kind:'daily' as const,from:'2038-04-01 00:00:00',to:'2038-04-02 23:59:59'};
 expect(()=>normalizeInput(multi)).toThrow('complete Taipei day');await expect(planAi({query:async()=>[[],[]]} as unknown as Pick<Connection,'query'>,multi)).rejects.toThrow('complete Taipei day');
 expect(()=>normalizeInput({...multi,to:'2038-04-02 12:00:00'},{dailyDays:true})).toThrow('complete Taipei day');
 const f=fixture();try{const data=(await f.app.inject('/api/v1/channels/8/prompt')).json().data;expect(data).not.toHaveProperty('media');expect(data).not.toHaveProperty('omittedMedia');}finally{await f.app.close();}
});
const checks=async(f:ReturnType<typeof fixture>,path='/api/v1/ai/days/2038-04-01/prompt')=>{
 const r=await f.app.inject(path);expect(r.statusCode,r.body).toBe(200);
 const validate=responseValidator(PUBLIC_ENDPOINTS.find(e=>e.path==='/api/v1/ai/days/prompt')!);expect(validate(r.json()),JSON.stringify(validate.errors)).toBe(true);
 const data=r.json().data,result=data.sourceChecks as PromptSourceChecks;
 return {data,result,by:new Map(result.channels.map((c:PromptSourceCheck)=>[c.channelId,c]))};
};
it('states the first unmet source condition of each unselected channel, with the records left after each one',async()=>{
 // 甲 and 乙 are the local fixture's channels: their only summary for the day was not produced by the system.
 const f=fixture([],[record(990001,'範例新聞甲（合成）',[1,1,0,0]),record(990002,'範例新聞乙（合成）',[1,1,0,0]),
  record(3,'週報台',[2,0,0,0],{data_types:'todate,week'}),record(4,'刪除台',[3,3,2,0]),record(5,'變動台',[1,1,1,1])]);
 try{
  const {data,result,by}=await checks(f);
  expect(result).toMatchObject({status:'complete',truncated:false,required:{dataType:'oneday',producer:'CLI',condition:'all',sourceLimit:1000,minimumVideos:2}});
  for(const id of [990001,990002])expect(by.get(id)).toMatchObject({included:false,passed:['period','data_type'],failed:'producer',records:{period:1,dataType:1,producer:0,active:0,dataTypes:['oneday']},events:null});
  expect(by.get(3)).toMatchObject({passed:['period'],failed:'data_type',records:{dataTypes:['todate','week']}});
  expect(by.get(4)).toMatchObject({passed:['period','data_type','producer'],failed:'active'});
  // Eligible in the check but not in the planner's earlier read: no condition is blamed.
  expect(by.get(5)).toMatchObject({included:false,failed:null});
  expect(data).toMatchObject({media:[],omittedMedia:[],sourceCount:0,blocked:'no_source_events'});
 }finally{await f.app.close();}
});
it('category and source limit failures keep the channel categories and the applied limit',async()=>{
 const f=fixture(source,[record(30,'泛藍台',[1,1,1,1],{tags:'[3][13]',in_condition:0}),record(31,'未分類台',[1,1,1,1],{tags:null,in_condition:0}),record(32,'超量台',[1,1,1,1],{tags:'[4]',in_condition:1})]);
 try{
  const {result,by}=await checks(f,'/api/v1/ai/days/2038-04-01/green/prompt?limit=2');
  expect(result.required).toMatchObject({condition:'green',sourceLimit:2,minimumVideos:1});
  expect(by.get(30)).toMatchObject({failed:'condition',conditionTags:[3,13]});expect(by.get(31)).toMatchObject({failed:'condition',conditionTags:null});
  expect(by.get(32)).toMatchObject({failed:'source_limit',passed:['period','data_type','producer','active','condition']});
  // The planner reads one row past the limit only to detect the overflow.
  expect(by.get(20)).toMatchObject({included:false,failed:'source_limit'});
  const check=f.statements.find(s=>isCheck(s.sql))!;expect(check.params[0]).toBe('%[4]%');expect(check.sql).toContain('ct.u_id=s.u_id');
 }finally{await f.app.close();}
});
it('event conditions name the one that fails and always agree with the planner',async()=>{
 const good=ids(2,'V'),row=(pk:number,events:unknown)=>({pk,u_id:pk,title:`台${pk}`,result_json:JSON.stringify(events)});
 const rows=[row(20,[{事件:'甲',描述:'',videoId:good}]),row(19,[]),row(18,[{事件:' ',描述:'',videoId:good},null,'x']),row(17,[{事件:'同',描述:'',videoId:good},{事件:'同',描述:'',videoId:good}]),
  row(16,[{事件:'無描述',videoId:good}]),row(15,[{事件:'壞編號',描述:'',videoId:['bad']}]),row(14,[{事件:'一支',描述:'',videoId:ids(1,'V')},{事件:'零支',描述:'',videoId:[]}]),row(13,{}),row(12,null)];
 const expected:[number,string|null][]=[[20,null],[19,'events'],[18,'event_name'],[17,'event_unique'],[16,'event_description'],[15,'event_video_ids'],[14,'event_videos'],[13,'payload'],[12,'payload']];
 const f=fixture(rows as unknown as typeof source);try{
  const {data,by}=await checks(f);
  expect([...by.values()].map(c=>[c.channelId,c.failed])).toEqual(expected);
  expect(by.get(14)!.events).toEqual({total:2,named:2,unique:2,described:2,validVideoIds:2,qualified:0,maxVideos:1});
  for(const c of by.values()){expect(c.included).toBe(c.failed===null);if(c.included)expect(c.events!.qualified).toBe(data.media.find((m:any)=>m.channelId===c.channelId).events.length);}
 }finally{await f.app.close();}
 const named=fixture();try{
  const {data,by}=await checks(named),reason:Record<string,string>={missing_title:'title',duplicate_title:'unique_title',invalid_result:'payload',no_qualifying_events:'event_videos'};
  expect(data.omittedMedia).toHaveLength(5);for(const m of data.omittedMedia)expect(by.get(m.channelId)).toMatchObject({included:false,failed:reason[m.reason]});
 }finally{await named.app.close();}
});
it('an unavailable or oversized check leaves reasons unknown and the preview intact; ranges and channels skip it',async()=>{
 const down=fixture(source,new DataSourceUnavailable('ER_STATEMENT_TIMEOUT'));try{
  const {data,result,by}=await checks(down);expect(result.status).toBe('unavailable');expect(data.media).toHaveLength(3);expect(by.get(20)).toMatchObject({failed:'event_videos',records:null});expect(by.size).toBe(source.length);
 }finally{await down.app.close();}
 const many=fixture([],Array.from({length:CHECKED_CHANNELS+1},(_,i)=>record(i+1,`台${i}`,[1,1,0,0])));try{
  const {result}=await checks(many);expect(result.truncated).toBe(true);expect(result.channels).toHaveLength(CHECKED_CHANNELS);
  many.statements.length=0;
  for(const path of ['/api/v1/ai/days/prompt?from=2038-04-01&to=2038-04-07','/api/v1/channels/8/prompt'])expect((await many.app.inject(path)).json().data).not.toHaveProperty('sourceChecks');
  expect(many.statements.some(s=>isCheck(s.sql))).toBe(false);
 }finally{await many.app.close();}
});
