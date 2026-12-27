import {sql,type SQL} from 'drizzle-orm';
import {DataSourceUnavailable,DataQueryFailed,type Reader} from '../db/client.js';
import {text} from './normalize.js';
import {idList,type Query} from './query.js';
import {cacheFilters} from './table.js';

/** The first and last date with a stored row, for a report whose whole period has no value; both null when nothing is stored. */
export interface StoredDates {from:string|null;to:string|null}
const DEADLINE={statementMs:1500} as const;
const date=(value:unknown)=>{const day=text(value).slice(0,10);return /^\d{4}-\d{2}-\d{2}$/.test(day)?day:null;};

/** Read only after a report came back empty. `rows` is everything after FROM up to the date order, and `day` its date
 * column: each end stops at its first match on the date index. Both ends share one statement, so one connection and one
 * deadline. A slow or failed read leaves the answer out, never the page. */
export async function storedDates(reader:Reader,day:SQL,rows:SQL):Promise<StoredDates|undefined>{
 const edge=(order:SQL)=>sql`(SELECT ${day} FROM ${rows} ORDER BY ${day} ${order} LIMIT 1)`;
 try{const row=(await reader.rows(sql`SELECT ${edge(sql`ASC`)} AS first_date,${edge(sql`DESC`)} AS last_date`,DEADLINE))[0];return {from:date(row?.first_date),to:date(row?.last_date)};}
 catch(error){if(error instanceof DataSourceUnavailable||error instanceof DataQueryFailed)return undefined;throw error;}
}
/** Daily category cache rows for exactly these categories. The bare tagid comparison lets the category index serve them. */
export function storedCategoryDates(reader:Reader,q:Query,recorded:SQL){
 const tagid=idList(q.tagid).sort((a,b)=>a-b).join(',');
 return storedDates(reader,sql`the_date`,sql`urt_show_tag_date WHERE ${cacheFilters(q)} ${tagid?sql`AND tagid=${tagid}`:sql``} AND ${recorded}`);
}
/** A stored word map as the reports read it: any object, and an empty one is a recorded day without words, drawn as 0. */
export const storedWords=(column:string)=>sql`LEFT(LTRIM(${sql.identifier(column)}),1)='{'`;
/** Whether any charted point has a value. */
export const charted=(series:readonly {points:readonly {value:number|null}[]}[])=>series.some(s=>s.points.some(p=>p.value!==null));
