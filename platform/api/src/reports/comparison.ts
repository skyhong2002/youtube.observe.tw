import {rolling} from './rolling.js';
import {mayorCandidateTerms} from '../../../ingestion/src/mayor-candidates.js';
import {CANDIDATE_LIST_VERSION} from '../../../shared/city-definitions.js';
import type {TrendStore} from '../trend-store.js';
import {trendAnalysis} from './trend-analysis.js';
import { sourceMap, sourceAliases } from './source-map.js';
import { sql } from 'drizzle-orm';
import type { Reader } from '../db/client.js';
import { BadQuery, NotFound, type Query } from './query.js';
import { latest, text } from './normalize.js';
import {charted,storedCategoryDates,storedWords} from './stored-dates.js';
import { cacheFilters, range, table, weights, type Register } from './table.js';
import { cacheLineageNote, publishedTagCache, unknownViewVideos, unknownViewNotes } from './cache-lineage.js';
import { groupDefinitions } from './group-definitions.js';

const candidateTerms = new Set(mayorCandidateTerms());

export function registerComparisons(register: Register, reader: Reader, clock: () => Date, trends?: TrendStore) {
    const compare = async (q: Query, terms: string[], groups: { name: string; filters: Query }[], title: string, group?: string) => {
        const roll=rolling(q),period=range(q,clock,7,90),from=roll.start(period.from);
        if(roll.explicit)title=title.replace(/七日(?=趨勢$|比較$)/,roll.label);
        const aliases: Record<string,string> = { tags_view:'tags_views',total_views:'tags_views',count_videos:'tags_video' }, raw = text(q.type)||'tags_views', type = aliases[raw] ?? raw;
        if (!['tags_views','tags_video','tags_result'].includes(type)) throw new BadQuery('Unknown comparison metric.');
        const derived = group ? trendAnalysis(trends,{kind:'video',group,from:period.from,to:period.to,...(roll.explicit?{window:String(roll.size)}:{})},terms[0],type) : undefined;
        const sources = derived?.sources?.map((s,i)=>({...groups[i],...s,records:[{mtime:derived.updatedAt,ctime:null}]})) ?? await Promise.all(groups.map(async g => {
            const records = await publishedTagCache(reader, await reader.rows(sql`SELECT pk,ctime,mtime,the_date,tags_views,tags_video,tags_result FROM urt_show_tag_date WHERE ${cacheFilters(g.filters)} AND the_date BETWEEN ${from} AND ${period.to} ORDER BY pk DESC`),g.filters);
            const days = new Map<string, Map<string,number>>(), seen = new Set<string>(), used: typeof records = [];
            for (const r of records) {
                const date = text(r.the_date).slice(0,10);
                if (seen.has(date)) continue;
                seen.add(date);
                const payload = sourceMap(r[type]);
                if (!payload) continue;
                const map = weights(sourceAliases(payload));
                const lineage = r._cacheLineage as {coverage:string;version:string}|undefined;
                // Only a known dictionary can establish a zero for an absent key.
                if (group && lineage?.coverage==='mayor-candidates' && !map.has(terms[0]) &&
                    (lineage.version!==`mayor-candidates-${CANDIDATE_LIST_VERSION}` || !candidateTerms.has(terms[0]))) continue;
                days.set(date,map);
                used.push(r);
            }
            return {...g,records,days,unknownViews:unknownViewVideos(used)};
        }));
        const rows: Record<string,string|number|null>[]=[];
        for (const date of period.dates) {
            const row: Record<string,string|number|null>={date};
            for (const [sourceIndex,s] of sources.entries()) for (const term of terms) {
                let observed=0,value=0;
                for(const day of roll.dates(date)){const map=s.days.get(day);if(map){observed++;value+=(map.get(term)??0)*(type==='tags_result'?100:1);}}
                const key=`series_${sourceIndex}_${terms.indexOf(term)}`; row[key]=roll.value(value,observed);row[`${key}：日數`]=observed;
            }
            rows.push(row);
        }
        const keys=sources.flatMap((s,i)=>terms.map((term,j)=>({key:`series_${i}_${j}`,label:groups.length>1?`${s.name}／${term}`:term})));
        const series=keys.map(({key,label})=>({name:label,unit:type==='tags_video'?'影片引用':type==='tags_views'?'觀看引用':'重要度',points:rows.map(r=>({time:String(r.date),value:r[key] as number|null}))}));
        // Several groups have several scopes and no single first date; only one selection is answered.
        const stored=!derived?.sources&&groups.length===1&&!charted(series)?await storedCategoryDates(reader,groups[0]!.filters,storedWords(type)):undefined;
        const unknownViews=sources.reduce((n,s)=>n+s.unknownViews,0);
        const filters=group?[
            {key:'view',label:'頻道分類',type:'select' as const,value:group,options:Object.entries(groupDefinitions).map(([value,d])=>({value,label:d.label}))},
            {key:'type',label:'觀測度量',type:'select' as const,value:type,options:[{value:'tags_views',label:'觀看引用'},{value:'tags_video',label:'影片引用'},{value:'tags_result',label:'重要度'}]},
            {key:'from',label:'起日',type:'date' as const,value:period.from},{key:'to',label:'迄日',type:'date' as const,value:period.to},
        ]:undefined;
        return {trend:roll.settings,filters,analysis:derived?.analysis,...table(title,[{key:'date',label:'日期',kind:'date'},...keys.flatMap(({key,label})=>[{key,label,kind:'number' as const},{key:`${key}：日數`,label:`${label} 覆蓋日`,kind:'number' as const}])],rows,q,{updatedAt:latest(...sources.flatMap(s=>s.records.flatMap(r=>[r.mtime,r.ctime]))),series,...(stored?{storedDates:stored}:{}),notes:[...(derived?.notes??[cacheLineageNote]),roll.note,'使用精確分類條件的日快取。分類可以重疊；不合併不同條件的單分類快取來冒充交集。','重要度沿用舊版 ×100 量尺；詞彙屬於快取產生當時的來源，新聞文章數不參與觀看計算。',...unknownViewNotes(unknownViews,groups.length>1?'各分類採用的日快取（分類可重疊，合計可能重複）':'採用的日快取')]}),evidenceCoverage:{unknownViewVideos:unknownViews}};
    };
    register('/tags/compare',(_p,q)=>{
        if(q.tags!==undefined&&(typeof q.tags!=='string'||q.tags.length>2048))throw new BadQuery('Invalid comparison terms.');
        const terms=[...new Set((text(q.tags)||'蔡英文,柯文哲,賴清德,侯友宜').split(',').map(s=>s.trim()).filter(Boolean))];
        if(terms.length>12||terms.some(t=>t.length>240))throw new BadQuery('Compare at most 12 terms, each at most 240 characters.');
        return compare(q,terms,[{name:'選定分類',filters:q}],'詞彙七日比較');
    });
    register('/keywords/:keyword/groups/trends',(p,q)=>{
        const key=text(q.view)||'position',g=Object.hasOwn(groupDefinitions,key)?groupDefinitions[key]:undefined;if(!g)throw new NotFound();
        return compare(q,[p.keyword],g.groups,`${p.keyword}：${g.label}七日趨勢`,key);
    });
}
