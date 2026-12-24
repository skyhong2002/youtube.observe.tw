import {describe,expect,it} from 'vitest';
import {MySqlDialect} from 'drizzle-orm/mysql-core';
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
  expect(seen[0]!.sql).not.toMatch(/live_log|SELECT \*/);for(const id of ids)expect(seen[0]!.sql).not.toContain(id);
  expect(stored!.get(ids[0]!)).toEqual({title:'現場',channelId:7,channelTitle:'三立',liveAt:'2026-10-11T09:59:00.000Z',updatedAt:'2026-10-11T10:00:00.000Z'});
  expect(stored!.has(ids[1]!)).toBe(false);
 });
 it('keeps a failed read apart from a missing video and hides no other error',async()=>{
  const failing=(error:Error)=>({rows:async()=>{throw error;}}) as unknown as Pick<Reader,'rows'>;
  expect(await storedStreams(failing(Object.create(DataQueryFailed.prototype) as Error),ids)).toBeUndefined();
  await expect(storedStreams(failing(new TypeError('bug')),ids)).rejects.toThrow('bug');
 });
});
