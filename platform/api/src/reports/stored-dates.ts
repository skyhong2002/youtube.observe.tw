import {sql,type SQL} from 'drizzle-orm';
import {DataSourceUnavailable,DataQueryFailed,type Reader} from '../db/client.js';
import {text} from './normalize.js';
import {idList,type Query} from './query.js';
import {cacheFilters} from './table.js';

/** The first and last date with a stored row, for a report whose whole period has no value; both null when nothing is stored. */
export interface StoredDates {from:string|null;to:string|null}
const DEADLINE={statementMs:1500} as const;
const date=(value:unknown)=>{const day=text(value).slice(0,10);return /^\d{4}-\d{2}-\d{2}$/.test(day)?day:null;};

/** Read only after a report came back empty. `rows` is everything after SELECT up to the date order, and `day` its date
 * column: each end stops at its first match on the date index. A slow or failed read leaves the answer out, never the page. */
export async function storedDates(reader:Reader,day:SQL,rows:SQL):Promise<StoredDates|undefined>{
 const edge=(order:SQL)=>reader.rows(sql`SELECT ${day} AS stored_date FROM ${rows} ORDER BY ${day} ${order} LIMIT 1`,DEADLINE);
 try{const [first,last]=await Promise.all([edge(sql`ASC`),edge(sql`DESC`)]);return {from:date(first[0]?.stored_date),to:date(last[0]?.stored_date)};}
 catch(error){if(error instanceof DataSourceUnavailable||error instanceof DataQueryFailed)return undefined;throw error;}
}
/** Daily category cache rows for exactly these categories. The bare tagid comparison lets the category index serve them. */
export function storedCategoryDates(reader:Reader,q:Query,recorded:SQL){
 const tagid=idList(q.tagid).sort((a,b)=>a-b).join(',');
 return storedDates(reader,sql`the_date`,sql`urt_show_tag_date WHERE ${cacheFilters(q)} ${tagid?sql`AND tagid=${tagid}`:sql``} AND ${recorded}`);
}
/** A stored word map with at least one entry; an empty object or array records nothing. */
export const storedWords=(column:string)=>sql`OCTET_LENGTH(${sql.identifier(column)})>2`;
/** Whether any charted point has a value. */
export const charted=(series:readonly {points:readonly {value:number|null}[]}[])=>series.some(s=>s.points.some(p=>p.value!==null));
