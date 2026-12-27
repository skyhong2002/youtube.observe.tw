import {describe,expect,it} from 'vitest';
import {MySqlDialect} from 'drizzle-orm/mysql-core';
import {buildApp} from '../src/app.js';
import {storedStreams} from '../src/reports/live-wall.js';
import {DataQueryFailed,type Reader} from '../src/db/client.js';

const ids=['QsGswQvRmtU','vr3XyVCR4T0','ylYJSBUgaMA','m_dhMSvUCIc'];
describe('live wall records',()=>{
 it('reads every stream once, narrowly and with bound IDs',async()=>{
  const seen:{sql:string;params:unknown[]}[]=[];
  const reader={rows:async(query:Parameters<Reader['rows']>[0])=>{seen.push(new MySqlDialect().sqlToQuery(query));
   return [{videoId:ids[0],u_id:7,title:'現場',channelTitle:'三立',mtime:'2026-10-11 18:00:00',live_at:'2026-10-11 17:59:00'}];}} as unknown as Pick<Reader,'rows'>;
  const stored=await storedStreams(reader,ids);
  expect(seen).toHaveLength(1);expect(seen[0]!.params).toEqual([...ids,...ids]);
  // The live row's mtime also moves on polls without viewers and for removed videos; the viewer log's does not.
  expect(seen[0]!.sql).toMatch(/MAX\(COALESCE\(l\.mtime,l\.ctime\)\) FROM urt_video_live_log l/);
  expect(seen[0]!.sql).not.toMatch(/log_json|SELECT \*/);for(const id of ids)expect(seen[0]!.sql).not.toContain(id);
  expect(stored!.get(ids[0]!)).toEqual({title:'現場',channelId:7,channelTitle:'三立',liveAt:'2026-10-11T09:59:00.000Z',updatedAt:'2026-10-11T10:00:00.000Z'});
  expect(stored!.has(ids[1]!)).toBe(false);
 });
 it('keeps a failed read apart from a missing video and hides no other error',async()=>{
  const failing=(error:Error)=>({rows:async()=>{throw error;}}) as unknown as Pick<Reader,'rows'>;
  expect(await storedStreams(failing(Object.create(DataQueryFailed.prototype) as Error),ids)).toBeUndefined();
  await expect(storedStreams(failing(new TypeError('bug')),ids)).rejects.toThrow('bug');
 });
 it('never caches a wall whose records could not be read, and gives the playlist no update time',async()=>{
  const wall=async(rows:()=>unknown[])=>{const app=buildApp({reader:{rows:async(query:Parameters<Reader['rows']>[0])=>new MySqlDialect().sqlToQuery(query).sql.includes('urt_video v')?rows():[],close:async()=>{}} as unknown as Reader});
   try{return await app.inject('/api/v1/live/walls/news');}finally{await app.close();}};
  const failed=await wall(()=>{throw new DataQueryFailed('ER_STATEMENT_TIMEOUT');});
  expect(failed.statusCode,failed.body).toBe(200);expect(failed.json().data.streams[0]).not.toHaveProperty('record');
  expect(failed.json().meta.warnings.join()).toContain('未核對不代表未收錄');expect(failed.headers['cache-control']??'').not.toMatch(/s-maxage=[1-9]/);
  const read=await wall(()=>[{videoId:ids[0],u_id:7,title:'現場',channelTitle:'三立',mtime:'2026-10-11 18:00:00',live_at:null}]);
  expect(read.json().data.streams.map((s:{record:unknown})=>s.record===null)).toEqual([false,true,true,true]);
  expect(read.json().meta.updatedAt).toBeNull();expect(read.json().meta.warnings.join()).not.toContain('未核對');
 });
});
