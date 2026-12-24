import type {Connection} from 'mysql2/promise';
import type {PromptSourceCheck,PromptSourceChecks,PromptSourceStep} from '../contracts.js';
import {conditionSql} from '../../../ai/src/planner.js';
import type {ChannelSource,Plan} from '../../../ai/src/contracts.js';
import {channelTagIds} from './daily-summary.js';
import {text} from './normalize.js';
type Row=Record<string,unknown>;
type Selection=Pick<Plan,'source'|'input'|'sourceCount'>;
/** More channels than this in one day are reported as truncated instead of being read. */
export const CHECKED_CHANNELS=1000;
const VIDEO_ID=/^[A-Za-z0-9_-]{11}$/;
const RECORD_STEPS:PromptSourceStep[]=['period','data_type','producer','active','condition'];
/** One bounded, aggregated read of the day's channel summaries: how many of each channel's records are left after
 * each condition in the planner's source query. It never reads a summary's text and never feeds the prompt. */
export async function readSourceRecords(db:Pick<Connection,'query'>,input:Plan['input']):Promise<Row[]>{
 const {from,to,dataType,userToken}=input,filter=conditionSql(input,'s');
 const taxonomy=filter.sql?`,ct.tags,(1=1${filter.sql}) AS in_condition`:'';
 const [rows]=await db.query(`SELECT s.u_id,c.title,s.period_records,s.type_records,s.producer_records,s.active_records,s.data_types${taxonomy} FROM (SELECT a.u_id,COUNT(*) AS period_records,SUM(a.data_type=?) AS type_records,SUM(a.data_type=? AND BINARY a.user_token=BINARY ?) AS producer_records,SUM(a.data_type=? AND BINARY a.user_token=BINARY ? AND a.del_flag IS NULL) AS active_records,GROUP_CONCAT(DISTINCT a.data_type ORDER BY a.data_type SEPARATOR ',') AS data_types FROM urt_channel_ai a WHERE a.date_from=? AND a.date_to=? GROUP BY a.u_id ORDER BY a.u_id LIMIT ?) s LEFT JOIN urt_channel c ON c.u_id=s.u_id${filter.sql?' LEFT JOIN urt_count ct ON ct.u_id=s.u_id':''} ORDER BY s.u_id`,
  [...filter.params,dataType,dataType,userToken,dataType,userToken,from,to,CHECKED_CHANNELS+1]);
 return rows as unknown as Row[];
}
/** Restates the planner's event filter one condition at a time; each count is what is left after that condition. */
function eventCounts(list:unknown[],minimum:number):NonNullable<PromptSourceCheck['events']>{
 const rows=list.filter(Boolean) as {事件?:unknown;描述?:unknown;videoId?:unknown}[],names=new Map<unknown,number>();
 for(const e of rows)names.set(e.事件,(names.get(e.事件)??0)+1);
 const named=rows.filter(e=>typeof e.事件==='string'&&e.事件.trim()),unique=named.filter(e=>names.get(e.事件)===1);
 const described=unique.filter(e=>typeof e.描述==='string');
 const videos=described.flatMap(e=>Array.isArray(e.videoId)&&e.videoId.every(id=>typeof id==='string'&&VIDEO_ID.test(id))?[e.videoId.length]:[]);
 return {total:list.length,named:named.length,unique:unique.length,described:described.length,validVideoIds:videos.length,qualified:videos.filter(n=>n>=minimum).length,maxVideos:Math.max(0,...videos)};
}
function parsedEvents(value:unknown):unknown[]|null{
 try{const payload=JSON.parse(String(value)),list=Array.isArray(payload)?payload:payload.events;return Array.isArray(list)?list:null;}catch{return null;}
}
/** Walks the steps in order and stops at the first one that does not hold; later steps stay unstated. */
function walk(steps:[PromptSourceStep,boolean][]):Pick<PromptSourceCheck,'passed'|'failed'>{
 const at=steps.findIndex(([,holds])=>!holds);
 return {passed:steps.slice(0,at<0?undefined:at).map(([step])=>step),failed:at<0?null:steps[at]![0]};
}
/** Where each channel's summary left the source selection. `records` is null when the day's records could not be read:
 * the channels the planner did read are still explained, and the others stay unknown. */
export function sourceChecks(records:Row[]|null,read:Row[],plan:Selection):PromptSourceChecks{
 const {input}=plan,condition=input.condition??'all',minimumVideos=condition==='all'?2:1;
 const listed=new Map((records??[]).slice(0,CHECKED_CHANNELS).map(r=>[Number(r.u_id),r])),rows=new Map(read.map((r,i)=>[Number(r.u_id),{row:r,position:i}]));
 const included=new Set((plan.source as ChannelSource[]).map(s=>s.pk)),titles=new Map<string,number>();
 for(const r of read)titles.set(text(r.title),(titles.get(text(r.title))??0)+1);
 const channels=[...new Set([...rows.keys(),...listed.keys()])].map((channelId):PromptSourceCheck=>{
  const record=listed.get(channelId),source=rows.get(channelId),title=text(source?.row.title??record?.title);
  const base={channelId,title:title.trim()||null,
   records:record?{period:Number(record.period_records),dataType:Number(record.type_records),producer:Number(record.producer_records),active:Number(record.active_records),dataTypes:text(record.data_types).split(',').filter(Boolean)}:null,
   conditionTags:record&&typeof record.tags==='string'?channelTagIds(record.tags):null};
  if(source){
   const list=parsedEvents(source.row.result_json),events=list&&eventCounts(list,minimumVideos);
   const result=walk([...RECORD_STEPS.map((step):[PromptSourceStep,boolean]=>[step,true]),['source_limit',source.position<input.limit],
    ['title',!!title.trim()],['unique_title',titles.get(title)===1],['payload',!!events],['events',!!events?.total],['event_name',!!events?.named],['event_unique',!!events?.unique],
    ['event_description',!!events?.described],['event_video_ids',!!events?.validVideoIds],['event_videos',!!events?.qualified]]);
   return {...base,included:included.has(String(source.row.pk)),...result,events};
  }
  const steps:[PromptSourceStep,boolean][]=[['period',base.records!.period>0],['data_type',base.records!.dataType>0],['producer',base.records!.producer>0],['active',base.records!.active>0],['condition',condition==='all'||Number(record!.in_condition)===1]];
  // Eligible but unread: either the cap was reached, or the records changed between the two reads (no failed step).
  if(plan.sourceCount>input.limit)steps.push(['source_limit',false]);
  return {...base,included:false,...walk(steps),events:null};
 });
 return {status:records?'complete':'unavailable',truncated:(records?.length??0)>CHECKED_CHANNELS,required:{dataType:input.dataType,producer:input.userToken,condition,sourceLimit:input.limit,minimumVideos},channels};
}
