import {sql} from 'drizzle-orm';
import type {Reader,Row} from '../db/client.js';
import {aiBusinessKey,canonicalHash} from '../../../shared/ai-business-key.js';
import type {ChannelEventDetail} from '../../../shared/channel-event-link.js';
import {personLabel,type ToneEvidence} from '../../../shared/people.js';
import {validatedEvidence} from './tone-evidence.js';
import {dailyLineage} from './ai-lineage.js';
import {buildTopics} from './topics.js';
import {aiItems,object,text} from './normalize.js';
import {BadQuery, NotFound, bounded, positiveId, type Query} from './query.js';

/** Exact channel citations always name the event as well as the underlying
 * record. Never mistake a reordered source row for the event the reader saw. */
export function channelEventSelection(q:Query) {
    if ([q.event,q.item,q.daily,q.snapshot].every(v=>v===undefined)) return null;
    if (typeof q.pk!=='string' || typeof q.event!=='string' || !q.event.trim() || q.event.length>4000
        || q.limit!==undefined || q.offset!==undefined)
        throw new BadQuery('A channel event requires its source ID and event title without pagination.');
    if (q.condition!==undefined && (typeof q.condition!=='string' || !/^[a-zA-Z0-9_-]{1,40}$/.test(q.condition))) throw new BadQuery('Invalid daily condition.');
    const pk=positiveId(q.pk);
    const item=q.item===undefined?undefined:bounded(q.item,0,0,9999);
    const event=q.event.trim();
    if (q.snapshot===undefined && q.daily===undefined) return {pk,item,event};
    if (typeof q.daily!=='string' || typeof q.snapshot!=='string' || !/^[a-f0-9]{64}$/.test(q.snapshot))
        throw new BadQuery('A snapshot requires a daily report and a full run ID.');
    return {pk,item,event,snapshot:{dailyId:positiveId(q.daily),runId:q.snapshot}};
}

/** The published daily report may point to a channel analysis whose PK was
 * since overwritten. Resolve only its immutable, still-published input and
 * only events actually cited by this daily report. No mutable fallback. */
export async function channelSnapshot(reader:Reader,id:number,pk:number,snapshot:{dailyId:number;runId:string}){
    const [daily]=await reader.rows(sql`SELECT pk,ctime,mtime,date_from,date_to,data_type,user_token,condition_type,result_json
        FROM urt_ai_date WHERE pk=${snapshot.dailyId} AND del_flag IS NULL AND OCTET_LENGTH(result_json)<=2097152 LIMIT 1`);
    if(!daily)throw new NotFound();
    const lineage=await dailyLineage(reader,daily);
    const source=lineage?.sources.get(id);
    if(lineage?.state!=='immutable-snapshot' || lineage.runId!==snapshot.runId || !source || source.pk!==pk)
        throw new NotFound();
    const topics=buildTopics(snapshot.dailyId,daily.result_json,lineage.channels,lineage.sources);
    const cited=new Set(topics.flatMap(t=>t.evidence.filter(e=>e.channelId===id).map(e=>e.event)));
    const date=text(daily.date_from).slice(0,10);
    return {
        rows:[{...source,date_from:daily.date_from,date_to:daily.date_to,data_type:daily.data_type,user_token:daily.user_token,ctime:daily.ctime,mtime:daily.mtime}],
        from:date,to:text(daily.date_to).slice(0,10),dates:[date],
        withheld:0,diverged:0,malformed:0,withheldDates:[],divergedDates:[],malformedDates:[],
        cited,channelTitle:lineage.channels.get(id)!
    };
}

/** The daily model doesn't receive the channel's tone labels. A label may be
 * reattached only to the exact cited event and titles from its published input.
 * A changed projection, uncertain run identity or changed video hides the label. */
export async function channelEventTones(reader:Reader,id:number,record:Row,index:number,detail:ChannelEventDetail):Promise<ToneEvidence[]>{
    if(record.data_type!=='oneday' || !detail.people.length || !detail.videos.length || detail.invalidReferences
        || detail.videos.some(v=>!v.title) || (!detail.snapshot&&!record.tsPublished))return [];
    const raw=object(aiItems(record.result_json)[index]);
    if(!detail.snapshot&&!Array.isArray(raw.人物評價))return [];
    const key={u_id:id,date_from:record.date_from,date_to:record.date_to,data_type:record.data_type,user_token:record.user_token};
    const runs=await reader.rows(sql`SELECT r.input_json,r.result_json FROM ts_ai_runs r
        JOIN urt_channel_ai c ON c.pk=r.target_pk AND c.u_id=${id} AND c.del_flag IS NULL
            AND c.date_from=${record.date_from} AND c.date_to=${record.date_to} AND c.data_type='oneday'
            AND BINARY c.user_token=BINARY ${record.user_token} AND BINARY c.result_json=BINARY r.result_json
        WHERE r.workflow='ai.channel' AND r.status='published' AND r.target_pk=${record.pk}
            AND r.business_key_sha256=${aiBusinessKey('urt_channel_ai',key)} AND OCTET_LENGTH(r.input_json)<=4194304
            ${detail.snapshot?sql`AND r.updated_at<=(SELECT created_at FROM ts_ai_runs WHERE run_id=${record.snapshot_run_id} AND workflow='ai.daily' AND status='published')`:sql``}
        LIMIT 2`);
    if(runs.length!==1)return [];
    const plan=object(object(runs[0].input_json).plan);
    if(plan.table!=='urt_channel_ai'||canonicalHash(object(plan.key))!==canonicalHash(key)||!Array.isArray(plan.source))return [];
    const strip=({人物評價,...event}:Row)=>event;
    const expected=canonicalHash(strip(raw));
    const candidates=aiItems(runs[0].result_json).map(object).filter(e=>canonicalHash(strip(e))===expected);
    if(candidates.length!==1 || (raw.人物評價!==undefined && canonicalHash(candidates[0])!==canonicalHash(raw)))return [];
    const videos=detail.videos.map(v=>({videoId:v.videoId,title:v.title!}));
    const original=plan.source.map(object);
    if(videos.some(v=>{
        const matches=original.filter(o=>o.videoId===v.videoId);
        return matches.length!==1 || Number(matches[0].u_id)!==id || matches[0].title!==v.title;
    }))return [];
    return validatedEvidence({people:detail.people.filter(personLabel),videos},candidates[0]);
}
