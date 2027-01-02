// Only fixed aggregate counters leave the process. No terms, SQL, filters or IDs.
type Metric='searchRejected'|'publicLoaded'|'publicReused'|'peopleReused'|'peopleLoaded'|'aggregateRejected'|'listingRejected'|'peopleRejected'|'peopleBytesRejected'|'disconnected'
    |'totalScan'|'totalLongScan'|'totalAvailable'|'totalDeferred'|'totalUnavailable'
    |'coverageScan'|'coverageLongScan'|'coverageAvailable'|'coverageDeferred'|'coverageUnavailable';
export function reportCounters(write=(line:string)=>{if(!process.stderr.writableNeedDrain)process.stderr.write(line);}){
    let counts:Partial<Record<Metric,number>>|undefined;
    return (metric:Metric)=>{
        if(!counts){
            counts={};
            setTimeout(()=>{
                const sample=counts;
                counts=undefined;
                try{write(JSON.stringify({event:'report-counters',counts:sample})+'\n');}
                catch{/* Diagnostics must never affect requests. */}
            },10000).unref();
        }
        counts[metric]=(counts[metric]??0)+1;
    };
}
export const countReport=reportCounters();
