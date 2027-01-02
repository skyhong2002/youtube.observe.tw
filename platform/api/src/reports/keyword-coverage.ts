import {readQueue} from '../report-admission.js';
import {countReport} from '../report-counters.js';
import type {SQL} from 'drizzle-orm';
import {MySqlDialect} from 'drizzle-orm/mysql-core';
import {DataSourceUnavailable,type Reader,type Row} from '../db/client.js';
import {videoFilterDigest} from '../public-api/cursor.js';
import {keywordVideoCache} from './keyword-video-cache.js';

/** Source coverage is independent of the keyword, sort and page. Use the
 * actual aggregate statement and bound values, including vocabulary, rule,
 * effective Taipei dates, taxonomy, search and cursor ceiling. Match counts use a separate cache
 * keyed by their full SQL, including every exact term identity. Keep short results for 15 s. */
export function keywordCoverage(reader:Reader,background?:Reader,waitMs=4500){
    const dialect=new MySqlDialect();
    const shared=keywordVideoCache<Row[]>({maxKeys:64,maxPending:4,maxResultBytes:1024,maxBytes:128*1024});
    // One long coverage scan and one long term count may be pending.
    // Serialize them before the isolated connection, including after a page
    // stops waiting. Repeated identical requests join the same promise.
    // Keep the first result through the second scan (up to 30 s) and a retry.
    const long=keywordVideoCache<Row[]>({ttlMs:60000,maxKeys:16,maxPending:1,maxResultBytes:1024,maxBytes:32*1024});
    const totals=keywordVideoCache<Row[]>({maxKeys:32,maxPending:2,maxResultBytes:1024,maxBytes:64*1024});
    const longTotals=keywordVideoCache<Row[]>({ttlMs:60000,maxKeys:16,maxPending:1,maxResultBytes:1024,maxBytes:32*1024});
    const serial=readQueue(1,1,31000,'aggregateRejected');
    return async (statement:SQL,large:boolean,operation:'keyword-video-count'|'video-list-count'|'keyword-video-coverage'='keyword-video-coverage'):Promise<Row[]|null>=>{
        const {sql,params}=dialect.sqlToQuery(statement);
        const key=videoFilterDigest({sql,params});
        const isolated=large&&background;
        const total=operation!=='keyword-video-coverage';
        const cache=total?(isolated?longTotals:totals):(isolated?long:shared);
        const read=cache({keyword:key},undefined,async()=>{
            const scan=()=>{
                countReport(total?(isolated?'totalLongScan':'totalScan'):(isolated?'coverageLongScan':'coverageScan'));
                return (isolated||reader).rows(statement,{operation,...(total&&!isolated?{statementMs:7000}:{})});
            };
            const rows=await (isolated?serial(scan):scan());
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
            countReport(total?(result===null?'totalDeferred':'totalAvailable'):(result===null?'coverageDeferred':'coverageAvailable'));
            return result;
        }catch(error){
            if(error instanceof DataSourceUnavailable){
                countReport(total?'totalUnavailable':'coverageUnavailable');
                return null;
            }
            throw error;
        }finally{clearTimeout(timer);}
    };
}
