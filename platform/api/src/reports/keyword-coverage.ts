import {countReport} from '../report-counters.js';
import type {SQL} from 'drizzle-orm';
import {MySqlDialect} from 'drizzle-orm/mysql-core';
import {DataSourceUnavailable,type Reader,type Row} from '../db/client.js';
import {videoFilterDigest} from '../public-api/cursor.js';
import {keywordVideoCache} from './keyword-video-cache.js';

/** Source coverage is independent of the keyword, sort and page. Use the
 * actual aggregate statement and bound values, including vocabulary, rule,
 * effective Taipei dates, taxonomy, search and cursor ceiling. Never share a
 * match count, snippet or listing here. Keep successes for at most 15 s. */
export function keywordCoverage(reader:Reader,background?:Reader,waitMs=4500){
    const dialect=new MySqlDialect();
    const shared=keywordVideoCache<Row[]>({maxKeys:64,maxPending:4,maxResultBytes:1024,maxBytes:128*1024});
    // Only one distinct long scan at a time; repeats join its promise even
    // after the original page stopped waiting. Never queue work behind it.
    const long=keywordVideoCache<Row[]>({maxKeys:16,maxPending:1,maxResultBytes:1024,maxBytes:32*1024});
    return async (statement:SQL,large:boolean):Promise<Row[]|null>=>{
        const {sql,params}=dialect.sqlToQuery(statement);
        const key=videoFilterDigest({sql,params});
        const isolated=large&&background;
        const cache=isolated?long:shared;
        const read=cache({keyword:key},undefined,async()=>{
            countReport(isolated?'coverageLongScan':'coverageScan');
            const rows=await (isolated||reader).rows(statement,{operation:'keyword-video-coverage'});
            if(rows.length!==1)throw new DataSourceUnavailable();
            return rows;
        });
        let timer:ReturnType<typeof setTimeout>|undefined;
        try{
            // Optional counts can finish on the isolated connection after
            // returning the verified page with its existing unavailable notice.
            const result=isolated?await Promise.race([read,new Promise<null>(resolve=>{
                timer=setTimeout(()=>resolve(null),waitMs);
            })]):await read;
            countReport(result===null?'coverageDeferred':'coverageAvailable');
            return result;
        }catch(error){
            if(error instanceof DataSourceUnavailable){
                countReport('coverageUnavailable');
                return null;
            }
            throw error;
        }finally{clearTimeout(timer);}
    };
}
