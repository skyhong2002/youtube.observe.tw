import {countReport} from '../report-counters.js';
import {readQueue} from '../report-admission.js';
import {sql} from 'drizzle-orm';
import {DataSourceUnavailable, type Reader, type Row} from '../db/client.js';
import {channelEventHref} from '../../../shared/channel-event-link.js';
import {personLabel, type MediaTone, type PeopleCoverage, type PeopleEvent, type ToneEvidence} from '../../../shared/people.js';
import {validatedEvidence} from './tone-evidence.js';
import {publishedChannelAi} from './channel-ai.js';
import {channelTopics} from './channel-ai-shapes.js';
import {aiItems, latest, object, taipeiDate, text} from './normalize.js';
import {BadQuery, bounded, dateFilter, type Query} from './query.js';

const maxSources = 3600, maxBytes = 48 * 1024 * 1024, maxVideos = 80_000;
const maxTitleBytes = 16 * 1024 * 1024, maxPersonReferences = 1_000_000;
type Reserve = (bytes:number) => Promise<void>;
const maxEvents = 40_000, maxReferences = 120_000, maxNames = 150_000;
const shift = (date: string, days: number) => new Date(Date.parse(date) + days * 86400000).toISOString().slice(0,10);
export interface PeopleWindow {
    coverage: PeopleCoverage;
    dates: string[];
    observed: Set<string>;
    events: PeopleEvent[];
}

function checkBounds(exceeded: boolean) {
    if (exceeded) throw Object.assign(new Error('Analysis exceeds the read budget. Select a shorter period.'), {statusCode: 422});
}

/** Exact byte identities only. Omit an ambiguous ID even if one of its owners matches. */
async function resolveVideos(reader: Reader, ids: string[], reserve: Reserve) {
    let titleBytes = 0;
    const videos = new Map<string, {owner: number; title: string} | null>();
    for (let i = 0; i < ids.length; i += 4000) {
        const batch = ids.slice(i,i+4000);
        const rows = await reader.rows(sql`SELECT v.videoId,v.u_id,LEFT(v.title,512) AS title
            FROM JSON_TABLE(${JSON.stringify(batch)},'$[*]' COLUMNS(
                requested VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin PATH '$')) ids
            STRAIGHT_JOIN urt_video v ON v.videoId=ids.requested AND BINARY v.videoId=BINARY ids.requested LIMIT 8001`);
        const bytes = rows.reduce((total,row) => total + Buffer.byteLength(text(row.title)),0);
        titleBytes += bytes;
        checkBounds(rows.length > 8000 || titleBytes > maxTitleBytes);
        await reserve(bytes);
        for (const row of rows) {
            const id = text(row.videoId);
            videos.set(id, videos.has(id) ? null : {owner:Number(row.u_id),title:text(row.title)});
        }
    }
    return videos;
}

// Reuse the public, verified portion of a channel/day when two date ranges overlap.
// Every window still selects the latest PKs and checks the complete input budget.
// Cache before cross-topic reconciliation: an excluded date can change a conflict.
type SourceSlice = {
    events: PeopleEvent[]; invalid: number; updatedAt: string|null;
    links: string[][]; missing: string[]; expires: number; bytes: number;
};
type SliceCache = {items: Map<string,SourceSlice>; bytes:number};
const slices=new WeakMap<Reader,SliceCache>();
function remember(cache:SliceCache,key:string,source:SourceSlice){
    const size=JSON.stringify(source).length*2+source.events.length*512+512;
    const cap=112*1024*1024;
    if(size>cap/4)return;
    const old=cache.items.get(key);
    if(old){cache.bytes-=old.bytes;cache.items.delete(key);}
    while(cache.bytes+size>cap||cache.items.size>=6000){
        const first=cache.items.keys().next().value!;
        cache.bytes-=cache.items.get(first)!.bytes;
        cache.items.delete(first);
    }
    source.bytes=size;
    cache.items.set(key,source);
    cache.bytes+=size;
}

/** Latest revision per channel/day. Never fall back to an older version if the latest is pending.
 * Source metadata first bounds payloads. Each batch rechecks ownership, revision and size before
 * using the same publication gate as exact channel citations. No partial result on budget overflow.
 */
async function readWindow(reader: Reader, dates: string[], reserve: Reserve, id?: number, cache?:SliceCache, freshness?:{expires:number}, refresh=false): Promise<PeopleWindow> {
    const from = dates[0], to = dates.at(-1)!;
    const active = id ? sql`c.u_id=${id}` : sql`(c.flag_del IS NULL OR c.flag_del<1)`;
    const metadata = await reader.rows(sql`SELECT a.pk,a.u_id,a.date_from,a.mtime,OCTET_LENGTH(a.result_json) AS bytes
        FROM urt_channel_ai a JOIN urt_channel c ON c.u_id=a.u_id
        JOIN (SELECT MAX(pk) AS pk FROM urt_channel_ai
            WHERE data_type='oneday' AND del_flag IS NULL AND TIME(date_from)='00:00:00'
            AND date_from BETWEEN ${from+' 00:00:00'} AND ${to+' 00:00:00'}
            ${id ? sql`AND u_id=${id}` : sql``} GROUP BY u_id,date_from) chosen ON chosen.pk=a.pk
        WHERE ${active} ORDER BY a.date_from DESC,a.pk DESC LIMIT ${maxSources+1}`);
    const bytes = metadata.reduce((n,r) => n + Number(r.bytes),0);
    checkBounds(metadata.length > maxSources || bytes > maxBytes);
    const now=performance.now();
    const selected=new Map<string,SourceSlice>(), pending=new Map<string,string>();
    const needed=metadata.filter(r=>{
        const key=JSON.stringify([r.pk,r.u_id,r.date_from,r.bytes,r.mtime]);
        const found=cache?.items.get(key);
        if(refresh||!found||found.expires<=now){pending.set(String(r.pk),key);return true;}
        selected.set(String(r.pk),found);
        if(freshness)freshness.expires=Math.min(freshness.expires,found.expires);
        return false;
    });
    if(cache && selected.size)countReport('peopleSliceHit');
    await reserve(needed.reduce((n,r)=>n+Number(r.bytes),0));
    const observed = new Set<string>(), channels = new Set<number>(), ids = new Set<string>();
    const fresh: PeopleEvent[] = [], tones = new Map<PeopleEvent, Row>();
    let updatedAt: string | null = null, sources = 0, invalid = 0, references = 0, names = 0, personReferences = 0;
    // One prepared statement for all batch sizes. Keep the publication
    // gate's independent 400-row and 16 MiB limits, including for large JSON.
    for (let i = 0; i < needed.length;) {
        const batch:Row[]=[];
        let bytes=0;
        while(i<needed.length&&batch.length<400){
            const row=needed[i]!;
            if(batch.length&&bytes+Number(row.bytes)>16*1024*1024)break;
            batch.push(row);
            bytes+=Number(row.bytes);
            i++;
        }
        const selectedRows=batch.map(r=>[r.pk,r.u_id,r.date_from,r.bytes]);
        const rows = await reader.rows(sql`SELECT a.pk,a.u_id,a.date_from,a.date_to,a.data_type,a.user_token,
            a.ai_type,a.ctime,a.mtime,a.result_json,LEFT(c.title,256) AS channelTitle
            FROM JSON_TABLE(${JSON.stringify(selectedRows)},'$[*]' COLUMNS(
                pk BIGINT UNSIGNED PATH '$[0]',owner_id BIGINT UNSIGNED PATH '$[1]',
                starts DATETIME PATH '$[2]',payload_bytes BIGINT UNSIGNED PATH '$[3]')) chosen
            STRAIGHT_JOIN urt_channel_ai a ON a.pk=chosen.pk AND a.u_id=chosen.owner_id
                AND a.date_from=chosen.starts AND OCTET_LENGTH(a.result_json)=chosen.payload_bytes
            STRAIGHT_JOIN urt_channel c ON c.u_id=a.u_id WHERE ${active}
            AND a.del_flag IS NULL AND a.data_type='oneday'
            AND NOT EXISTS (SELECT 1 FROM urt_channel_ai newer WHERE newer.u_id=a.u_id
                AND newer.date_from=a.date_from AND newer.data_type='oneday' AND newer.del_flag IS NULL AND newer.pk>a.pk)
            ORDER BY a.date_from DESC,a.pk DESC`);
        const visible = await publishedChannelAi(reader, rows);
        for (const row of visible.rows) {
            const date = text(row.date_from).slice(0,10), channelId = Number(row.u_id);
            const raw = aiItems(row.result_json);
            const topics = channelTopics(raw);
            if (!topics.some(topic => topic.title)) continue;
            const slice:SourceSlice={events:[],links:[],missing:[],invalid:0,
                updatedAt:latest(row.ctime,row.mtime),expires:now+60000,bytes:0};
            selected.set(String(row.pk),slice);
            for (const [item,topic] of topics.entries()) {
                if (!topic.title) continue;
                const people = topic.people.filter(personLabel);
                references += topic.videos.length;
                names += people.length;
                personReferences += people.length * topic.videos.length;
                checkBounds(fresh.length >= maxEvents || references > maxReferences || names > maxNames
                    || people.length > 100 || topic.videos.length > 500 || personReferences > maxPersonReferences);
                const event: PeopleEvent = {
                    date, channelId, channelTitle:text(row.channelTitle), model:text(row.ai_type) || null,
                    title:topic.title, description:topic.description, category:topic.category,
                    camp:topic.camp, angle:topic.angle, ...(topic.campEvidence!==undefined ? {campEvidence:topic.campEvidence} : {}), ...(topic.focus ? {focus:topic.focus} : {}), people,
                    href:channelEventHref({channelId,pk:Number(row.pk),event:topic.title,item}),
                    videos:topic.videos.map(videoId => ({videoId,title:''})), evidence:[]
                };
                fresh.push(event);
                slice.events.push(event);
                slice.links.push(topic.videos);
                slice.invalid += topic.invalidReferences;
                for (const video of topic.videos) ids.add(video);
                const ratings = object(raw[item]).人物評價;
                if (row.tsPublished && Array.isArray(ratings)) tones.set(event,{人物評價:ratings});
            }
        }
    }
    checkBounds(ids.size > maxVideos);
    const resolved = await resolveVideos(reader,[...ids],reserve);
    const unresolved = new Set<string>();
    const seen = new Map<string, MediaTone | null>();
    const key = (e:ToneEvidence) => e.videoId + ':' + e.name;
    const events:PeopleEvent[]=[];
    references=names=personReferences=0;
    for(const r of metadata){
        const pk=String(r.pk),slice=selected.get(pk);
        if(!slice)continue;
        const token=pending.get(pk);
        if(token){
            for(const event of slice.events){
                event.videos=event.videos.filter(video=>{
                    const source=resolved.get(video.videoId);
                    if(source?.owner!==event.channelId){
                        slice.missing.push(event.channelId+':'+video.videoId);
                        return false;
                    }
                    video.title=source.title;
                    return true;
                });
                const raw=tones.get(event);
                if(raw)event.evidence=validatedEvidence(event,raw);
            }
        }
        sources++;
        observed.add(slice.events[0]!.date);
        channels.add(slice.events[0]!.channelId);
        updatedAt=latest(updatedAt,slice.updatedAt);
        invalid+=slice.invalid;
        for(const k of slice.missing)unresolved.add(k);
        for(const [i,event] of slice.events.entries()){
            const links=slice.links[i]!;
            for(const video of links)ids.add(video);
            names+=event.people.length;
            references+=links.length;
            personReferences+=links.length*event.people.length;
            checkBounds(events.length>=maxEvents||ids.size>maxVideos||names>maxNames||
                references>maxReferences||personReferences>maxPersonReferences);
            events.push(event);
            for(const entry of event.evidence){
                const previous=seen.get(key(entry));
                seen.set(key(entry),previous===undefined||previous===entry.tone?entry.tone:null);
            }
        }
    }
    // Copy only conflicting entries. Never mutate evidence held by another window.
    for(const [i,event] of events.entries()){
        if(event.evidence.some(entry=>seen.get(key(entry))===null))
            events[i]={...event,evidence:event.evidence.filter(entry=>seen.get(key(entry))!==null)};
    }
    if(cache)for(const [pk,token] of pending){
        const part=selected.get(pk);
        if(part)remember(cache,token,part);
    }
    return {dates, observed, events, coverage:{
        from,to,days:dates.length,observedDays:observed.size,channels:channels.size,sources,
        withheldSources:metadata.length - sources,unresolvedVideos:unresolved.size + invalid,updatedAt
    }};
}

// Cache completed public source windows per reader. Never cache individual search
// strings, raw AI payloads or partial computations. A successful load carries the
// actual publication timestamps and is replaced as a whole on refresh.
const eventCosts=new WeakMap<PeopleEvent,number>();
const completed=new WeakMap<Reader, Map<string,{value:PeopleWindow;expires:number;bytes:number}>>();
export function enablePeopleCache(reader:Reader,preload=false){
    completed.set(reader,new Map());
    slices.set(reader,{items:new Map(),bytes:0});
    let stopped=false;
    // The dedicated worker can populate overlapping inputs before the first
    // burst. Do not hold up readiness or start a second fill under load.
    const warm=async(initial=false)=>{
        for(const days of initial?['7','30','90']:['7','30']){
            if(stopped)return;
            if(!windows.get(reader)?.size)await peopleWindow(reader,{days}).catch(()=>{});
        }
    };
    if(preload)void warm(true);
    const first=preload?undefined:setTimeout(()=>void warm(),5000).unref();
    // Refresh the dedicated worker in smaller groups while the previous
    // inputs are still usable. A full cycle takes 45 s. Never extend a
    // slice's expiry on failure, or enqueue maintenance behind a backlog.
    let group=0;
    const rotate=()=>{
        if(stopped||(windows.get(reader)?.size??0)>1)return;
        const date=shift(taipeiDate(new Date()),-1-group*15);
        group=(group+1)%6;
        void loadWindow(reader,{days:'15',date},undefined,true).catch(()=>countReport('peopleRefreshFailed'));
    };
    const timer=preload?setInterval(rotate,7500).unref():setInterval(()=>void warm(),60000).unref();
    return ()=>{stopped=true;clearTimeout(first);clearInterval(timer);completed.delete(reader);slices.delete(reader);};
}

// Bound aggregate input across overlapping, unrelated windows. This budget counts database
// payload bytes, not actual heap usage, and is released even if the next batch fails.
const reserved = new WeakMap<Reader,number>();
const queues = new WeakMap<Reader,ReturnType<typeof readQueue>>();
const longQueues = new WeakMap<Reader,ReturnType<typeof readQueue>>();
const waitingForBytes = new WeakMap<Reader,Set<()=>void>>();
// Only an initial reservation may wait. A batch already holding memory
// cannot wait for another batch holding memory. Recheck after waking.
function waitForRelease(reader:Reader,waitMs:number){
    const waiting=waitingForBytes.get(reader)??new Set<()=>void>();
    waitingForBytes.set(reader,waiting);
    return new Promise<void>(resolve=>{
        const done=()=>{clearTimeout(timer);waiting.delete(done);resolve();};
        const timer=setTimeout(done,waitMs);
        waiting.add(done);
    });
}
const windows = new WeakMap<Reader,Map<string,Promise<PeopleWindow>>>();
export async function peopleWindow(reader: Reader, q: Query, id?: number): Promise<PeopleWindow> {
    return loadWindow(reader,q,id,false);
}
async function loadWindow(reader:Reader,q:Query,id:number|undefined,refresh:boolean):Promise<PeopleWindow>{
    const days = bounded(q.days,7,1,90), to = dateFilter(q.date) ?? shift(taipeiDate(new Date()),-1);
    if (to < '1001-01-01') throw new BadQuery('Date is outside the supported window.');
    const key = [to,days,id ?? 'all'].join(':');
    const cache=completed.get(reader),hit=cache?.get(key);
    if(!refresh&&hit&&hit.expires>performance.now()){
        countReport('peopleReused');
        return hit.value;
    }
    const current = windows.get(reader) ?? new Map<string,Promise<PeopleWindow>>();
    const existing = current.get(key);
    if (existing) return existing;
    // Long cross-channel histories yield between SQL batches so a short
    // window or single channel can progress on the same connection. Serialize
    // fills in each lane. Both lanes share the same payload reservation.
    const lane=cache&&!id&&days>30?longQueues:queues;
    const run=lane.get(reader)??(cache?readQueue(1,72,7500,'peopleRejected'):readQueue(4,8,1500,'peopleRejected'));
    lane.set(reader,run);
    windows.set(reader,current);
    let held = 0;
    const reserve = async (bytes: number) => {
        // Releasing a small window can wake several readers. Only reserve
        // when the entire input fits and never restart the wait budget.
        const until=Math.min(deadline,performance.now()+1250);
        while(!held && (reserved.get(reader)??0)+bytes>maxBytes+maxTitleBytes){
            const remaining=until-performance.now();
            if(remaining<=0)break;
            await waitForRelease(reader,remaining);
        }
        const total = (reserved.get(reader) ?? 0) + bytes;
        if (total > maxBytes + maxTitleBytes) {
            countReport('peopleBytesRejected');
            throw new DataSourceUnavailable(undefined,'pool-admission');
        }
        reserved.set(reader,total);
        held += bytes;
    };
    // Web fetches time out at 12 s. Stop starting new statements well before then
    // without extending the per-statement deadline of the underlying reader.
    const deadline = performance.now() + 10_000;
    const timed: Reader = {
        rows(query,options) {
            if (performance.now() >= deadline) throw new DataSourceUnavailable(undefined,'statement-deadline');
            return reader.rows(query,options);
        },
        close:async () => {}
    };
    // Coalesce per window before admission. Queued windows hold no SQL
    // connection or payload bytes, and count towards the same 10s deadline.
    const freshness={expires:performance.now()+60000};
    const load = run(async()=>{
        try{return await readWindow(timed,Array.from({length:days},(_,i) => shift(to,i+1-days)),reserve,id,slices.get(reader),freshness,refresh);}
        finally{
            if(held){
                reserved.set(reader,(reserved.get(reader)??0)-held);
                waitingForBytes.get(reader)?.forEach(wake=>wake());
            }
        }
    });
    current.set(key,load);
    try {
        const value=await load;
        if(cache){
            countReport('peopleLoaded');
            let bytes=0;
            for(const event of value.events){
                let size=eventCosts.get(event);
                if(size===undefined){size=JSON.stringify(event).length*2+512;eventCosts.set(event,size);}
                bytes+=size;
                if(bytes>64*1024*1024)break;
            }
            if(bytes<=64*1024*1024) {
                const now=performance.now();
                cache.delete(key);
                let total=bytes;
                for(const [k,v] of cache)if(v.expires<=now)cache.delete(k);else total+=v.bytes;
                for(const [k,v] of cache){if(total<=112*1024*1024&&cache.size<160)break;cache.delete(k);total-=v.bytes;}
                cache.set(key,{value,bytes,expires:freshness.expires});
            }
        }
        return value;
    } finally {
        current.delete(key);
    }
}
