import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {ReadApi} from '../components/people/observation-recovery';
import {nearbyWindow, nearbyVideos} from './video-recovery';

const search={from:'2026-10-08',to:'2026-10-08',q:'交通',min:'150',column:'viewCount',limit:'20',or:['1','4'],offset:'0',unrelated:'skip'};
const window=nearbyWindow(search)!;
test('only short, complete calendar windows qualify for a single optional read',()=>{
    assert.deepEqual(window,{from:search.from,to:search.to,start:'2026-10-01',end:'2026-10-15'});
    for(const patch of [{to:'2026-10-15'},{to:'2026-10-07'},{from:'2026-02-30'}, {to:''},
        {hours:'1'},{days:'2'},{since:'2026-10-08'},{until:'2026-10-09'},{rankingPool:'early'},{cursor:'next'}])
        assert.equal(nearbyWindow({...search,...patch}),undefined);
});
test('matches use Taipei days, preserve multiple filters and identify incomplete counts',async()=>{
    let request:unknown;
    const read=(dates:string[],hasNext=false):ReadApi=>async(path,filters,options)=>{
        request={path,filters,options};
        return {ok:true,response:{data:{rows:dates.map(publishedAt=>({publishedAt})),total:null,offset:0,hasNext}}} as never;
    };
    const query=(dates:string[],more=false)=>nearbyVideos(read(dates,more),'tags/3/videos',search,window);
    const dates=['2026-10-14T23:05:00Z','2026-10-09T02:05:00Z','2026-10-08T16:00:00Z','2026-10-07T15:59:59Z'];
    assert.deepEqual(await query(dates),{date:'2026-10-09',count:2,partial:false});
    assert.deepEqual(request,{path:'tags/3/videos',filters:{from:window.start,to:window.end,q:'交通',min:'150',column:'publishedAt',limit:'50',or:['1','4']},options:{optional:true}});
    assert.deepEqual(await query(dates,true),{date:'2026-10-09',count:2,partial:true});
    assert.equal(await query([]),null);
    for(const date of ['missing','2026-09-30','2026-10-08']) assert.equal(await query([date]),undefined);
    assert.equal(await nearbyVideos(async()=>{throw Error()},'videos',search,window),undefined);
    assert.equal(await nearbyVideos(()=>new Promise(()=>{}),'videos',search,window,1),undefined);
});
