import mysql,{type RowDataPacket} from 'mysql2/promise';
import {sql} from 'drizzle-orm';
import type {FastifyInstance} from 'fastify';
import type {AuthRuntime} from '../auth/index.js';
import {privateAuthReply} from '../auth/index.js';
import {AuthStoreFailure} from '../auth/store.js';
import {boundedLimiter,RateLimitError} from '../rate-limit.js';
import {lookupContent,parseContentQuery} from './content.js';
import {quotaConfig,youtubeQuota,type QuotaConfig} from './youtube-quota.js';
import {youtubeChannelPreviewResolver,youtubePreviewResolver} from './youtube-preview.js';
import {createReader,DataQueryFailed,DataSourceUnavailable,type Reader} from '../db/client.js';
import {enrichPublicMedia} from '../reports/media.js';
import {integer,tagIds,taipeiSql,text,timestamp} from '../reports/normalize.js';
import {withChannelUploads,type AccountActivity,type AccountActivityList,type EditorialActivityKind,type ChannelDirectory,type DirectoryChannel,type ChannelUploads,type ManagedChannelList} from '../../../shared/manage-contracts.js';
const DAY=86400000,CHANNELS_MAX=20000;
/** State-schema DATETIME(3) values are UTC wall time; legacy urt_* values are Taipei and go through timestamp(). */
const utc=(value:unknown)=>{const s=text(value);if(!s)return null;const at=new Date(s.includes('T')?s:s.replace(' ','T')+'Z');return Number.isFinite(+at)?at.toISOString():null;};
const later=(a:string|null,b:string|null)=>!a?b:!b?a:a>b?a:b;
export const editorialKind=(action:string):EditorialActivityKind=>action==='candidate.submit'?'nomination':action.startsWith('candidate.')?'decision':'event';
type Group={id:unknown;n?:unknown;at?:unknown;action?:unknown};
export interface ActivityGroups {follows:Group[];saves:Group[];apiKeys:Group[];feeds:Group[];sessions:Group[];roles:Group[];editorial:Group[];keywordReviews?:Group[]}
/** Per-account counts from the account and audit tables; accounts without any row are left to the caller. */
export function accountActivity(groups:ActivityGroups):AccountActivity[]{
 const out=new Map<number,AccountActivity>();
 const entry=(row:Group)=>{const id=integer(row.id);if(id===null||id<1)return null;let item=out.get(id);if(!item)out.set(id,item={userId:id,follows:0,saves:0,apiKeys:0,feed:false,sessions:0,editorial:{event:0,nomination:0,decision:0},keywordReviews:0,roleChanges:0,lastActiveAt:null});item.lastActiveAt=later(item.lastActiveAt,utc(row.at));return item;};
 const count=(row:Group)=>integer(row.n)??0;
 for(const row of groups.follows){const item=entry(row);if(item)item.follows=count(row);}
 for(const row of groups.saves){const item=entry(row);if(item)item.saves=count(row);}
 for(const row of groups.apiKeys){const item=entry(row);if(item)item.apiKeys=count(row);}
 for(const row of groups.feeds){const item=entry(row);if(item)item.feed=true;}
 // A session is a login, not an action, so it never moves lastActiveAt.
 for(const row of groups.sessions){const item=entry({id:row.id});if(item)item.sessions=count(row);}
 for(const row of groups.roles){const item=entry(row);if(item)item.roleChanges=count(row);}
 for(const row of groups.editorial){const item=entry(row);if(item)item.editorial[editorialKind(text(row.action))]+=count(row);}
 for(const row of groups.keywordReviews??[]){const item=entry(row);if(item)item.keywordReviews+=count(row);}
 return [...out.values()].sort((a,b)=>a.userId-b.userId);
}
export interface ActivityStore {activity():Promise<AccountActivity[]>;close():Promise<void>}
/** Small read-only pool on the account (state) credentials; keyword-review and candidate tables are outside its grants. */
export function mysqlActivityStore(databaseUrl:string):ActivityStore{
 const pool=mysql.createPool({uri:databaseUrl,connectionLimit:2,queueLimit:16,connectTimeout:3000,dateStrings:true,timezone:'Z',supportBigNumbers:true,bigNumberStrings:true,multipleStatements:false});
 const query=async(statement:string)=>{const [rows]=await pool.query<RowDataPacket[]>({sql:'SET STATEMENT max_statement_time=5 FOR '+statement,timeout:6000});return rows as Group[];};
 return {close:()=>pool.end(),async activity(){
  // One after another: the small pool must not queue seven reads per request.
  const results:Group[][]=[];for(const statement of [
   'SELECT user_id id,COUNT(*) n,MAX(created_at) at FROM ts_reader_follows GROUP BY user_id',
   'SELECT user_id id,COUNT(*) n,MAX(updated_at) at FROM ts_reader_saves GROUP BY user_id',
   'SELECT user_id id,SUM(revoked_at IS NULL) n,MAX(GREATEST(created_at,COALESCE(last_used_at,created_at),COALESCE(revoked_at,created_at))) at FROM ts_reader_api_keys GROUP BY user_id',
   'SELECT user_id id,created_at at FROM ts_reader_feed_tokens',
   'SELECT user_id id,COUNT(*) n FROM ts_auth_sessions WHERE expires_at>UTC_TIMESTAMP(3) GROUP BY user_id',
   'SELECT actor_id id,COUNT(*) n,MAX(created_at) at FROM ts_auth_role_audit WHERE actor_id IS NOT NULL GROUP BY actor_id',
   "SELECT SUBSTRING(actor,6) id,action,COUNT(*) n,MAX(created_at) at FROM ts_editorial_audit WHERE actor LIKE 'user:%' GROUP BY actor,action LIMIT 10000",
  ])results.push(await query(statement));
  const [follows,saves,apiKeys,feeds,sessions,roles,editorial]=results as [Group[],Group[],Group[],Group[],Group[],Group[],Group[]];
  // Keyword review tables arrive with migration 015 and their own grants; before that they count as none.
  const keywordReviews=await query("SELECT SUBSTRING(actor,6) id,COUNT(*) n,MAX(created_at) at FROM ts_keyword_review_audit WHERE actor LIKE 'user:%' GROUP BY actor LIMIT 10000").catch((error:unknown)=>{const code=(error as {code?:unknown})?.code;if(code==='ER_TABLEACCESS_DENIED_ERROR'||code==='ER_NO_SUCH_TABLE')return [] as Group[];throw error;});
  return accountActivity({follows,saves,apiKeys,feeds,sessions,roles,editorial,keywordReviews});
 }};
}
export {channelStatus} from '../../../shared/manage-contracts.js';
/** Every tracked channel, archived included, without scanning video history on the bookmarklet path. */
async function channelDirectory(reader:Reader,now:Date):Promise<ChannelDirectory>{
 const [rows,names]=await Promise.all([
  reader.rows(sql`SELECT c.u_id,c.youtube_id,LEFT(c.title,256) AS title,c.flag_del,c.ctime,c.stime,c.subscriberCount,c.videoCount,n.tags FROM urt_channel c LEFT JOIN urt_count n ON n.u_id=c.u_id ORDER BY c.u_id LIMIT ${CHANNELS_MAX+1}`),
  reader.rows(sql`SELECT tag_id,LEFT(tag_name,64) AS tag_name,del_flag FROM urt_tag ORDER BY tag_id LIMIT 1000`),
 ]);
 if(rows.length>CHANNELS_MAX)throw new DataQueryFailed('MANAGE_CHANNEL_BOUND');
 const used=new Set<number>();
 const channels=rows.flatMap((r):DirectoryChannel[]=>{
  const id=integer(r.u_id);if(id===null||id<1)return [];
  const tags=tagIds(r.tags);for(const tag of tags)used.add(tag);
  return [{channelId:id,channelTitle:text(r.title)||String(id),youtubeChannelId:text(r.youtube_id),archived:(integer(r.flag_del)??0)>=1,tags,subscribers:integer(r.subscriberCount),videos:integer(r.videoCount),statsAt:timestamp(r.stime),addedAt:timestamp(r.ctime)}];
 });
 // Every live category is listed so the editor can offer one nobody uses yet; a retired one only while a channel still carries it.
 const tags=names.flatMap(r=>{const id=integer(r.tag_id),retired=(integer(r.del_flag)??0)>=1;return id!==null&&(used.has(id)||!retired)?[{id,name:text(r.tag_name)||String(id)}]:[];});
 return enrichPublicMedia(reader,{channels,tags,generatedAt:now.toISOString()});
}
async function channelUploads(reader:Reader,now:Date):Promise<ChannelUploads>{
 const since=taipeiSql(new Date(+now-7*DAY));
 const [latest,recent]=await Promise.all([
  reader.rows(sql`SELECT u_id,MAX(publishedAt) AS latest FROM urt_video GROUP BY u_id`,{statementMs:10000}),
  reader.rows(sql`SELECT u_id,COUNT(*) AS n FROM urt_video WHERE publishedAt>=${since} GROUP BY u_id`,{statementMs:10000}),
 ]);
 const week=new Map(recent.map(row=>[integer(row.u_id),integer(row.n)??0]));
 const uploads=latest.flatMap(row=>{
  const channelId=integer(row.u_id);
  return channelId===null||channelId<1?[]:[{channelId,latestVideoAt:timestamp(row.latest),weekVideos:week.get(channelId)??0}];
 });
 return {uploads,generatedAt:now.toISOString()};
}
/** Preserve the complete response for clients that do not request a section. */
export async function managedChannels(reader:Reader,now:Date):Promise<ManagedChannelList>{
 const [directory,uploads]=await Promise.all([channelDirectory(reader,now),channelUploads(reader,now)]);
 return withChannelUploads(directory,uploads);
}
const unavailableCodes=new Set(['ECONNREFUSED','ECONNRESET','ETIMEDOUT','PROTOCOL_CONNECTION_LOST','ER_ACCESS_DENIED_ERROR','ER_DBACCESS_DENIED_ERROR','ER_TABLEACCESS_DENIED_ERROR','ER_STATEMENT_TIMEOUT','ER_NO_SUCH_TABLE','ER_CON_COUNT_ERROR']);
/** Session-admin overview reads behind /auth/admin; Fastify owns /auth in production, so the UI proxy never serves them. */
export async function registerManage(app:FastifyInstance,auth:AuthRuntime,options:{stateUrl?:string;reportsUrl?:string;store?:ActivityStore|null;reader?:Reader;clock?:()=>Date;quota?:QuotaConfig}={}){
 const quota=options.quota??quotaConfig(process.env);
 const clock=options.clock??(()=>new Date()),store=options.store!==undefined?options.store:auth.enabled&&options.stateUrl?mysqlActivityStore(options.stateUrl):null,reader=options.reader??createReader(options.reportsUrl);
 app.addHook('onClose',async()=>{if(store&&options.store===undefined)await store.close();if(!options.reader)await reader.close();});
 const resolveYoutube=youtubePreviewResolver(),resolveChannel=youtubeChannelPreviewResolver();
 const allowContent=boundedLimiter(60,60000,300);
 await app.register(async routes=>{
  routes.setErrorHandler((error,_request,reply)=>{privateAuthReply(reply);if(error instanceof RateLimitError)return reply.header('Retry-After',String(error.retryAfter)).code(429).send({error:{code:'RATE_LIMITED'}});const code=error&&typeof error==='object'&&'code' in error?String(error.code):'';const unavailable=error instanceof AuthStoreFailure||error instanceof DataSourceUnavailable||error instanceof DataQueryFailed||unavailableCodes.has(code);return reply.code(unavailable?503:500).send({error:{code:unavailable?'ACCOUNT_UNAVAILABLE':'ACCOUNT_FAILED'}});});
  routes.get('/auth/admin/user-activity',async(req,reply)=>{if(!await auth.requireAdmin(req,reply))return reply;if(!store)return reply.code(503).send({error:{code:'ACCOUNT_UNAVAILABLE'}});return {activity:await store.activity(),generatedAt:clock().toISOString()} satisfies AccountActivityList;});
  routes.get('/auth/admin/youtube-quota',async(req,reply)=>{if(!await auth.requireAdmin(req,reply))return reply;return youtubeQuota(reader,quota,clock());});
  routes.get<{Querystring:Record<string,unknown>}>('/auth/admin/content',async(req,reply)=>{
   const user=await auth.requireAdmin(req,reply);if(!user)return reply;
   const query=parseContentQuery(req.query);if(!query)return reply.code(400).send({error:{code:'INVALID_REQUEST'}});
   if(!allowContent(auth.actor(user),+clock()))throw new RateLimitError();
   return lookupContent(reader,query,clock(),resolveYoutube,resolveChannel);
  });
  routes.get<{Querystring:{view?:unknown}}>('/auth/admin/channels',async(req,reply)=>{
   if(!await auth.requireAdmin(req,reply))return reply;
   switch(req.query.view){
    case 'directory':return channelDirectory(reader,clock());
    case 'uploads':return channelUploads(reader,clock());
    case undefined:return managedChannels(reader,clock());
    default:return reply.code(400).send({error:{code:'INVALID_REQUEST'}});
   }
  });
 });
}
