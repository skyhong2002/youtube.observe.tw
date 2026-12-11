import {sql} from 'drizzle-orm';
import type {Reader,Row} from '../db/client.js';
import {integer,text} from '../reports/normalize.js';
import type {YoutubeQuotaDay,YoutubeQuotaKey,YoutubeQuotaStatus} from '../../../shared/manage-contracts.js';
const SHARED='youtube_data_api_v3',COMMENTS='youtube_data_api_v3_comments',KEY=/^youtube_data_api_v3:key:([0-9a-f]{12})$/,DAYS=14,DAY=86400000;
export interface QuotaConfig {daily:number;perKey:number|null;comments:number;labels:Map<string,string>}
const budget=(value:string|undefined,fallback:number|null)=>{if(!value?.trim())return fallback;const n=Number(value);return Number.isSafeInteger(n)&&n>0?n:fallback;};
/** Same variables the YouTube workers read; YOUTUBE_KEY_LABELS is `fingerprint:label,…` and never holds a key. */
export function quotaConfig(env:NodeJS.ProcessEnv):QuotaConfig{
 const labels=new Map<string,string>();
 for(const part of (env.YOUTUBE_KEY_LABELS??'').split(',')){const [fp,...rest]=part.split(':'),label=rest.join(':').trim().slice(0,40);if(fp&&/^[0-9a-f]{12}$/.test(fp.trim())&&label)labels.set(fp.trim(),label);}
 return {daily:budget(env.INGESTION_YOUTUBE_DAILY_QUOTA_BUDGET,9000)!,perKey:budget(env.INGESTION_YOUTUBE_KEY_QUOTA_BUDGET,null),comments:budget(env.INGESTION_YOUTUBE_COMMENT_QUOTA_BUDGET,600)!,labels};
}
export function pacificDate(at:Date){const p=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).format(at);return p;}
/** The next instant whose Pacific date differs: 07:00 or 08:00 UTC depending on daylight saving. */
export function pacificReset(now:Date){const today=pacificDate(now),next=new Date(Date.parse(today+'T00:00:00Z')+DAY);for(const hour of [7,8]){const at=new Date(+next+hour*3600000);if(pacificDate(at)!==today&&pacificDate(new Date(+at-1))===today)return at;}return new Date(+next+8*3600000);}
export function quotaStatus(rows:Row[],config:QuotaConfig,now:Date):YoutubeQuotaStatus{
 const today=pacificDate(now),byDay=new Map<string,YoutubeQuotaDay>(),fingerprints=new Set(config.labels.keys());
 let shared={used:0,limit:config.daily,exhausted:false},comments={used:0,limit:config.comments};const keys=new Map<string,YoutubeQuotaKey>();
 for(const row of rows){
  const date=text(row.d),provider=text(row.provider),used=(integer(row.consumed_units)??0)+(integer(row.reserved_units)??0),exhausted=row.google_exhausted_at!=null&&row.google_exhausted_at!=="";if(!/^\d{4}-\d{2}-\d{2}$/.test(date))continue;
  const day=byDay.get(date)??{date,used:0,keys:{}};byDay.set(date,day);const key=KEY.exec(provider)?.[1];
  if(provider===SHARED){day.used=used;if(date===today)shared={...shared,used,exhausted};}
  else if(provider===COMMENTS){if(date===today)comments={...comments,used};}
  else if(key){fingerprints.add(key);day.keys[key]=used;if(date===today)keys.set(key,{fingerprint:key,label:config.labels.get(key)??null,used,limit:config.perKey,exhausted});}
 }
 const listed=[...fingerprints].map(fp=>keys.get(fp)??{fingerprint:fp,label:config.labels.get(fp)??null,used:0,limit:config.perKey,exhausted:false});
 const order=[...config.labels.keys()];listed.sort((a,b)=>{const i=order.indexOf(a.fingerprint),j=order.indexOf(b.fingerprint);return (i<0?1e9:i)-(j<0?1e9:j)||a.fingerprint.localeCompare(b.fingerprint);});
 return {quotaDate:today,resetsAt:pacificReset(now).toISOString(),shared,comments,keys:listed,days:[...byDay.values()].sort((a,b)=>b.date.localeCompare(a.date)).slice(0,DAYS),generatedAt:now.toISOString()};
}
export async function youtubeQuota(reader:Reader,config:QuotaConfig,now:Date){
 const since=pacificDate(new Date(+now-(DAYS-1)*DAY));
 const rows=await reader.rows(sql`SELECT provider,DATE_FORMAT(quota_date,'%Y-%m-%d') AS d,consumed_units,reserved_units,google_exhausted_at FROM ingestion_youtube_quota_daily WHERE quota_date>=${since} AND (provider IN (${SHARED},${COMMENTS}) OR provider LIKE ${SHARED+':key:%'}) ORDER BY quota_date DESC LIMIT 500`);
 return quotaStatus(rows,config,now);
}
