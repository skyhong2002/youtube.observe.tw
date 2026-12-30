import {it,expect} from 'vitest';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {refreshChannelAvatars} from '../src/media-avatars.js';
import {MediaHttpStatusError} from '../../shared/media-cache/download.js';
import {readResolutions,writeResolutions,resolutionResult} from '../../shared/media-cache/resolutions.js';

const channelId='UC'+'A'.repeat(22),sourceUrl='https://yt3.ggpht.com/old';
const now=new Date('2026-01-01T00:00:00Z');

for(const cached of [false,true])for(const status of [404,410]){
 it('does not repeat a '+status+' for the same '+(cached?'cached':'stored')+' URL returned by the channel page',async()=>{
  const root=await mkdtemp(join(tmpdir(),'avatar-retry-'));
  try{
   const url=cached?'https://yt3.googleusercontent.com/cached':sourceUrl;
   if(cached)await writeResolutions(root,{version:1,entries:{'1':resolutionResult(channelId,sourceUrl,url,+now-1)}});
   const downloads:string[]=[];let pages=0;
   const options={root,channels:[{id:1,channelId,sourceUrl}],execute:true,resolveMissing:true,assertOwnership:async()=>{}};
   const deps={now:()=>now,resolve:async()=>{pages++;return url;},
    download:async(value:string)=>{downloads.push(value);throw new MediaHttpStatusError('DOWNLOAD_STATUS',status);}};
   const first=await refreshChannelAvatars(options,deps);
   expect(first.results).toEqual([{id:1,status:'failed',code:'DOWNLOAD_STATUS',httpStatus:status}]);
   expect(first).toMatchObject({lastProcessedId:1,truncated:false});
   expect((await readResolutions(root)).entries['1']).toEqual(resolutionResult(channelId,sourceUrl,null,+now));
   expect((await refreshChannelAvatars(options,deps)).results[0]?.code).toBe('RESOLUTION_BACKOFF');
   expect(pages).toBe(1);
   expect(downloads).toEqual([url]);
  }finally{await rm(root,{recursive:true,force:true});}
 });
}
