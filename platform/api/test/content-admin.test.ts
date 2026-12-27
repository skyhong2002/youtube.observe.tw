import {it,expect} from 'vitest';
import {MySqlDialect} from 'drizzle-orm/mysql-core';
import type {SQL} from 'drizzle-orm';
import type {Reader,Row} from '../src/db/client.js';
import {lookupContent,parseContentQuery} from '../src/manage/content.js';
const now=new Date('2026-11-15T12:00:00Z'),id='abcdefghijk',channelId='UCabcdefghijklmnopqrstuv',dialect=new MySqlDialect();
function fixture(tables:Record<string,Row[]>){
 const queries:{sql:string;params:unknown[]}[]=[];
 const reader:Reader={close:async()=>{},rows:async<T extends Row>(q:SQL)=>{const compiled=dialect.sqlToQuery(q);queries.push(compiled);const key=Object.keys(tables).find(k=>compiled.sql.includes(k));return (key?tables[key]:[]) as T[];}};
 return {reader,queries};
}
it('validates mutually exclusive bounded source and search queries',()=>{
 expect(parseContentQuery({source:`https://www.youtube.com/live/${id}`})).toEqual({source:`https://youtu.be/${id}`});
 expect(parseContentQuery({q:'  音樂  '})).toEqual({q:'音樂',kind:'live'});
 for(const q of [{q:'a'},{q:'x'.repeat(101)},{q:['music']},{q:'music',kind:'all'},{source:'https://evil.test/foo'},{source:channelId,q:'music'},{source:[channelId]},{q:'ab\ncd'}])expect(parseContentQuery(q)).toBeNull();
});
it('looks up exact source ingestion and owner tags without needing public cache rows',async()=>{
 const f=fixture({'FROM urt_video WHERE':[{videoId:id,u_id:7,title:'現場',ctime:'2026-11-15 20:00:00'}],'FROM urt_video_live l':[{videoId:id,u_id:7,title:'現場',del_flag:1}],'FROM urt_channel c':[{u_id:7,youtube_id:channelId,title:'樂團',flag_del:0,tags:'[1][8]'}]});
 const result=await lookupContent(f.reader,{source:`https://youtu.be/${id}`},now);
 expect(result).toMatchObject({videoId:id,channel:{channelId:7,youtubeChannelId:channelId,tags:[1,8],archived:false},video:{videoId:id,collectedAt:now.toISOString()},live:{retired:true}});
 expect(result.matches.map(m=>m.href)).toEqual([`/videos/${id}`,`/live/videos/${id}/trend`,'/channels/7']);
 expect(f.queries.every(q=>q.sql.startsWith('SELECT'))).toBe(true);
 expect(f.queries.slice(0,2).every(q=>q.sql.includes('BINARY'))).toBe(true);
});
it('does not claim unknown source is captured or silently resolve ambiguous handles',async()=>{
 expect(await lookupContent(fixture({}).reader,{source:`https://youtu.be/${id}`},now)).toMatchObject({channel:null,video:null,live:null,matches:[]});
 const f=fixture({'FROM urt_channel c':[{u_id:1},{u_id:2}]});
 expect((await lookupContent(f.reader,{source:'@duplicate'},now)).channel).toBeNull();
});
it('finds a live owner even before video metadata is ingested',async()=>{
 const f=fixture({'FROM urt_video_live l':[{videoId:id,u_id:7,title:null,del_flag:null}],'FROM urt_channel c':[{u_id:7,title:'台',youtube_id:channelId,tags:null}]});
 expect(await lookupContent(f.reader,{source:`https://youtu.be/${id}`},now)).toMatchObject({video:null,live:{videoId:id,title:id,channelId:7},channel:{channelId:7}});
});
it('escapes literal wildcard searches, includes retired lives and caps results',async()=>{
 const f=fixture({'FROM urt_video_live l':[{videoId:id,u_id:7,title:'100%_music',del_flag:1}]});
 const result=await lookupContent(f.reader,{q:'100%_!',kind:'live'},now);
 expect(result.matches).toMatchObject([{kind:'live',retired:true}]);
 expect(f.queries[0]!.params).toContain('%100!%!_!!%');
 expect(f.queries[0]!.sql).toContain('LIMIT 25');
 expect(f.queries[0]!.sql).not.toContain('del_flag=');
});
it('channel results carry their YouTube identity independently of the managed-channel list',async()=>{
 const f=fixture({'FROM urt_channel c':[{u_id:8,youtube_id:channelId,title:'頻道'}]});
 const result=await lookupContent(f.reader,{q:channelId,kind:'channel'},now);
 expect(result.matches[0]).toMatchObject({id:'8',youtubeChannelId:channelId,href:'/channels/8'});
 expect(f.queries[0]!.sql).toContain('BINARY c.youtube_id=BINARY');
});

it('resolves a new live owner without creating ingestion records or claiming collection',async()=>{
 const f=fixture({'FROM urt_channel c':[{u_id:7,youtube_id:channelId,title:'Owner',flag_del:0,tags:'[1]'}]});
 const result=await lookupContent(f.reader,{source:`https://youtu.be/${id}`},now,async videoId=>({videoId,title:'Live now',channelId,channelTitle:'Owner',broadcast:'live'}));
 expect(result).toMatchObject({youtube:{broadcast:'live',channelId},channel:{channelId:7},video:null,live:null});
 expect(f.queries.at(-1)?.params).toEqual([channelId,channelId]);expect(f.queries.every(q=>q.sql.startsWith('SELECT'))).toBe(true);
});

it('uses at most one public page per preview, even for an untracked owner or a failed watch lookup',async()=>{
 const calls:string[]=[];
 const subscribers={value:91900,approximate:true};
 const resolveChannel=async(source:string)=>{calls.push(source);return {channelId,title:'Owner',videos:{value:27,approximate:false},subscribers};};
 const watch=async(videoId:string)=>{calls.push(videoId);return {videoId,title:'Video',channelId,channelTitle:'Owner',broadcast:'video' as const,subscribers};};
 const query={source:`https://youtu.be/${id}`};
 const unknown=fixture({});
 const result=await lookupContent(unknown.reader,query,now,watch,resolveChannel);
 expect(result).toMatchObject({channel:null,video:null,live:null,matches:[],youtube:{channelId,subscribers}});
 expect(result.youtubeChannel).toBeUndefined();
 expect(calls.splice(0)).toEqual([id]);
 await lookupContent(unknown.reader,query,now,async videoId=>{calls.push(videoId);return null;},resolveChannel);
 expect(calls.splice(0)).toEqual([id]);
 const direct=await lookupContent(unknown.reader,{source:channelId},now,watch,resolveChannel);
 expect(direct.youtubeChannel).toMatchObject({channelId,videos:{value:27},subscribers});
 expect(calls.splice(0)).toEqual([channelId]);
 expect(unknown.queries.every(q=>q.sql.startsWith('SELECT'))).toBe(true);
 const known=fixture({'FROM urt_channel c':[{u_id:7,youtube_id:channelId}]});
 expect((await lookupContent(known.reader,query,now,watch,resolveChannel)).channel?.channelId).toBe(7);
 expect(calls.splice(0)).toEqual([id]);
 await lookupContent(known.reader,{source:channelId},now,watch,resolveChannel);
 await lookupContent(fixture({'FROM urt_channel c':[{u_id:1},{u_id:2}]}).reader,{source:'@duplicate'},now,watch,resolveChannel);
 expect(calls).toEqual([]);
});
it('checks an unknown handle against the resolved channel ID before offering to add it',async()=>{
 const f=fixture({'WHERE c.youtube_id=':[{u_id:12,youtube_id:channelId,title:'Owner',flag_del:1}]});
 const result=await lookupContent(f.reader,{source:'@owner'},now,undefined,async()=>({channelId,title:'Owner',videos:null,subscribers:null}));
 expect(result.channel).toMatchObject({channelId:12,archived:true});
 expect(f.queries.at(-1)?.params).toEqual([channelId,channelId]);
});
