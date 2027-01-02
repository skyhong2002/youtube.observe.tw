// Only fixed aggregate counters leave the process. No terms, SQL, filters or IDs.
type Metric=`${'peoplePage'|'listing'|'search'|'rankingList'}${'OK'|'Slow'|'Failed'}`|'searchIndexed'|'searchPrefix'|'searchIndexUnavailable'|'searchBroadFallback'|'searchDeepFallback'|'searchSparseFallback'|'homeOK'|'videoOK'|'evidenceOK'|'homeSlow'|'videoSlow'|'evidenceSlow'
    |'homeFailed'|'videoFailed'|'evidenceFailed'|'reportRequests'|'peopleWorkerRejected'|'peopleSliceHit'|'detailRejected'|'searchRejected'|'publicLoaded'|'publicReused'|'peopleReused'|'peopleLoaded'|'aggregateRejected'|'listingRejected'|'peopleRejected'|'peopleBytesRejected'|'peopleRefreshFailed'|'rankingArchiveHit'|'rankingRemote'|'rankingRemoteFailed'|'rankingRevisionRetry'|'rankingOutsideIndex'|'disconnected'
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

export function observeReport(path:string,status:number,milliseconds:number,search=false){
    const kind=path==='/api/v1/home'?'home':path==='/api/v1/videos/:id'?'video':
        path==='/api/v1/videos/:id/tags'?'evidence':
        path==='/api/v1/keywords/:keyword/videos'?'rankingList':
        path.startsWith('/api/v1/people')||path.endsWith('/insights')||path.endsWith('/channel-comparison')?'peoplePage':
        search&&path.endsWith('/videos')?'search':
        /^\/api\/v1\/(channels|videos|tags)(?:\/|$)/.test(path)?'listing':undefined;
    if(!kind)return;
    if(status>=500)countReport(`${kind}Failed`);
    if(status>=200&&status<300){
        countReport(`${kind}OK`);
        if(milliseconds>=2000)countReport(`${kind}Slow`);
    }
}
