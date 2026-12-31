import {rolling} from './rolling.js';
import {ReportReadBound} from './cache-weights.js';
import type {TrendStore} from '../trend-store.js';
import {registerLiveTaxonomyVideos} from './live-taxonomy-videos.js';
import {registerLiveContinuous} from './live-continuous.js';
import {registerLiveTagRanking} from './live-tag-ranking.js';
import {registerLiveVideoTrend} from './live-video-trend.js';
import { publishedLiveTagCache, cacheWindowNotes,cacheLineageNote } from './cache-lineage.js';
import { sql } from 'drizzle-orm';
import type { Reader, Row } from '../db/client.js';
import { BadQuery, NotFound, dateFilter, type Query } from './query.js';
import { integer, latest, object, text, timestamp } from './normalize.js';
import { cacheFilters, range, table, type Register } from './table.js';
import { groupDefinitions } from './group-definitions.js';
import {metricMap} from './live-cache-shapes.js';
export {metricMap,hourlyPeak} from './live-cache-shapes.js';
import {registerLiveComparisons} from './live-comparison.js';

const sourceNote = '直播快取依小時彙整。峰值加總不是同一時刻在線人數、不重複觀眾或累計觀看；舊快取未記錄詞彙版本。缺少資料保留空值。';

function group(key: string) { const found = Object.hasOwn(groupDefinitions, key) ? groupDefinitions[key] : undefined; if (!found) throw new NotFound(); return found; }
export function registerLiveExtra(register: Register, reader: Reader, clock: () => Date, trends?: TrendStore) {
    const cacheRange = async (q: Query, filters: Query[] = [q], days = 7) => {
        if (q.to !== undefined || q.from !== undefined || q.today !== undefined) return range(q, clock, days, 120);
        const dates = await Promise.all(filters.map(f => reader.rows(sql`SELECT MAX(the_date) AS latest FROM urt_show_live_tag_date WHERE ${cacheFilters(f)}`)));
        const last = dates.map(r => text(r[0]?.latest).slice(0, 10)).filter(Boolean).sort().at(-1);
        return range(last ? { ...q, to: last } : q, clock, days, 120);
    };
    registerLiveTagRanking(register,reader,clock);
    register('/live/groups/:group/hours', async (p, q) => {
        q={...q};for(const key of ['date','type'])if(q[key]==='')delete q[key];
        if (q.type !== undefined && !['count','views'].includes(text(q.type))) throw new BadQuery('Unknown hourly metric.');
        const roll=rolling(q,1),g=group(p.group),requested=dateFilter(q.date);
        const end=requested??(await cacheRange(q,g.groups.map(s=>s.filters),1)).to;
        const period=range(requested?{to:requested}:{...q,to:end},clock,1,90);
        const from=roll.start(period.from);
        let remaining=16*1024*1024;
        const sources=await Promise.all(g.groups.map(async s=>{
            const metadata=await reader.rows(sql`SELECT pk,ctime,mtime,the_date,OCTET_LENGTH(hour_result) AS hour_bytes FROM urt_show_live_tag_date WHERE pk IN (SELECT MAX(pk) FROM urt_show_live_tag_date WHERE ${cacheFilters(s.filters)} AND the_date BETWEEN ${from} AND ${end} GROUP BY the_date) LIMIT 120`);
            if(metadata.length>119)throw new ReportReadBound('Hourly group date capacity exceeded.');
            const visible=metadata.length?await publishedLiveTagCache(reader,metadata,s.filters):[];
            const accepted=visible.filter(r=>Number(r.hour_bytes)>0&&Number(r.hour_bytes)<=131072);
            remaining-=accepted.reduce((sum,r)=>sum+Number(r.hour_bytes),0);
            if(remaining<0)throw new ReportReadBound('Hourly group byte capacity exceeded.');
            const bodies=accepted.length?await reader.rows(sql`SELECT pk,OCTET_LENGTH(hour_result) AS body_bytes,hour_result FROM urt_show_live_tag_date WHERE ${sql.join(accepted.map(r=>sql`(pk=${r.pk} AND mtime <=> ${r.mtime} AND OCTET_LENGTH(hour_result)=${r.hour_bytes})`),sql` OR `)}`):[];
            const byId=new Map(bodies.map(r=>[String(r.pk),r])),days=new Map<string,Record<string,unknown>>();
            for(const r of accepted){
                const body=byId.get(String(r.pk));
                if(body&&Number(body.body_bytes)===Number(r.hour_bytes))days.set(text(r.the_date).slice(0,10),metricMap(body.hour_result));
            }
            return {...s,visible,days,oversized:visible.some(r=>Number(r.hour_bytes)>131072),withheld:metadata.length!==visible.length,changed:accepted.length!==days.size};
        }));
        const rows=period.dates.flatMap(date=>Array.from({length:24},(_,i)=>{
            const hour=String(i).padStart(2,'0');
            const values=Object.fromEntries(sources.map(s=>[s.name,roll.collect(date,d=>{
                const hours=s.days.get(d),value=object(hours?.[hour]??hours?.[String(i)]);
                return integer(q.type==='count'?value.count:value.views);
            })]));
            return {date,hour,...values} as Record<string,string|number|null>;
        }));
        const metric=q.type==='count'?'count':'views',single=period.from===end;
        const params=new URLSearchParams({...roll.params,...(single?{date:end}:{from:period.from,to:end}),type:metric});
        return table(`${g.label} ${single?end:period.from+' 至 '+end} 每小時直播`,[
            ...(!single?[{key:'date',label:'日期',kind:'date' as const}]:[]),{key:'hour',label:'台北時間'},
            ...sources.map(s=>({key:s.name,label:s.name,kind:'number' as const})),
        ],single?rows.map(({date,...row})=>row):rows,q,{
            trend:roll.settings,updatedAt:latest(...sources.flatMap(s=>s.visible.flatMap(r=>[r.mtime,r.ctime]))),
            series:sources.map(s=>({name:s.name,unit:metric==='count'?'部':'人次',points:rows.map(r=>({
                time:timestamp(`${r.date} ${r.hour}:00:00`)!,value:r[s.name] as number|null,
            }))})),
            notes:[sourceNote,roll.note,'窗口按台北時間的同一小時計算。',cacheLineageNote,...cacheWindowNotes(sources.flatMap(s=>s.visible)),
                ...(sources.some(s=>s.withheld)?['部分群組日期仍在發布，已隱藏該日期所有版本。']:[]),
                ...(sources.some(s=>s.changed)?['部分群組在讀取時變更，該日期顯示為缺值。']:[]),
                ...(sources.some(s=>s.oversized)?['部分群組的小時資料量過大，該日期顯示為缺值。']:[])],
            navigation:Object.entries(groupDefinitions).map(([key,value])=>({label:value.label,active:key===p.group,href:`/live/groups/${key}/hours?${params}`})),
            filters:[...(single?[{key:'date',label:'日期',type:'date' as const,value:end}]:[{key:'from',label:'起日',type:'date' as const,value:period.from},{key:'to',label:'迄日',type:'date' as const,value:end}]),
                {key:'type',label:'觀測度量',type:'select',value:metric,options:[{value:'views',label:'各影片峰值加總'},{value:'count',label:'直播影片數'}]}],
        });
    });
    registerLiveComparisons(register,reader,clock,trends);
    registerLiveTaxonomyVideos(register,reader,clock);
    registerLiveContinuous(register,reader,clock);
    registerLiveVideoTrend(register,reader,clock);
}
