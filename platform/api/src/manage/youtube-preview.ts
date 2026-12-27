import {parseChannelSource,YOUTUBE_VIDEO_ID,YOUTUBE_CHANNEL_ID} from '../../../shared/channel-admin.js';
import type {YoutubeChannelPreview,YoutubeContentPreview,YoutubePublicCount} from '../../../shared/content-admin.js';
const object=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
const list=(v:unknown):unknown[]=>Array.isArray(v)?v:[];

/** Read JSON only; never evaluate page scripts. */
function initialObject(html:string,assignment:RegExp):Record<string,unknown>{
 const marker=assignment.exec(html);if(!marker)return {};
 const start=marker.index+marker[0].length;if(html[start]!=='{')return {};
 let depth=0,quoted=false,escaped=false;
 for(let i=start;i<html.length;i++){
  const c=html[i];if(quoted){if(escaped)escaped=false;else if(c==='\\')escaped=true;else if(c==='"')quoted=false;}
  else if(c==='"')quoted=true;else if(c==='{')depth++;else if(c==='}'&&--depth===0){
   try{return object(JSON.parse(html.slice(start,i+1)));}catch{return {};}
  }
 }
 return {};
}

const scales:Record<string,number>={k:1e3,thousand:1e3,m:1e6,million:1e6,b:1e9,billion:1e9};
/** English header fields may combine both counts in one accessibility label. Ignore unlabelled numbers. */
function publicCount(labels:unknown[],unit:'video'|'subscriber'):YoutubePublicCount|null{
 for(const label of labels){
  if(typeof label!=='string'||label.length>200)continue;
  for(const field of label.split(/,\s+/)){
   const match=/^(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*(k|m|b|thousand|million|billion)?\s+(video|subscriber)s?$/i.exec(field.trim());
   if(!match||match[4].toLowerCase()!==unit||(!match[3]&&match[2]))continue;
   const scale=match[3]?scales[match[3].toLowerCase()]:1;
   const value=Math.round(Number(match[1].replaceAll(',','')+(match[2]??''))*scale);
   if(Number.isSafeInteger(value))return {value,approximate:!!match[3]};
  }
 }
 return null;
}

function ownerCounts(html:string,channelId:string){
 const data=initialObject(html,/\bytInitialData\s*=\s*/);
 const watch=object(object(data.contents).twoColumnWatchNextResults);
 for(const row of list(object(object(watch.results).results).contents)){
  const info=object(object(row).videoSecondaryInfoRenderer);
  const owner=object(object(info.owner).videoOwnerRenderer);
  if(object(object(owner.navigationEndpoint).browseEndpoint).browseId!==channelId)continue;
  const videos=object(owner.videoCountText);
  return {
   subscribers:publicCount([object(owner.subscriberCountText).simpleText],'subscriber'),
   videos:publicCount([videos.simpleText,list(videos.runs).map(run=>object(run).text).join('')],'video'),
  };
 }
 return {subscribers:null,videos:null};
}

export function parseYoutubePreview(html:string,id:string):YoutubeContentPreview|null{
 const player=initialObject(html,/\bytInitialPlayerResponse\s*=\s*/);
 const details=object(player.videoDetails),micro=object(object(player.microformat).playerMicroformatRenderer),live=object(micro.liveBroadcastDetails);
 if(details.videoId!==id||typeof details.channelId!=='string'||!YOUTUBE_CHANNEL_ID.test(details.channelId)||typeof details.title!=='string')return null;
 const broadcast=live.isLiveNow===true||details.isLive===true?'live':details.isUpcoming===true?'upcoming':typeof live.endTimestamp==='string'?'ended':details.isLiveContent===true?'unknown':'video';
 return {videoId:id,title:details.title.slice(0,500),channelId:details.channelId,channelTitle:typeof details.author==='string'?details.author.slice(0,256):details.channelId,broadcast,...ownerCounts(html,details.channelId)};
}

/** Only the requested channel's own header counts. The page may also contain many featured channels. */
export function parseYoutubeChannelPreview(html:string,source:string):YoutubeChannelPreview|null{
 const data=initialObject(html,/\bytInitialData\s*=\s*/);
 const meta=object(object(data.metadata).channelMetadataRenderer);
 const id=meta.externalId;
 if(typeof id!=='string'||!YOUTUBE_CHANNEL_ID.test(id))return null;
 if(source.startsWith('@')){
  const handle=parseChannelSource(meta.vanityChannelUrl);
  if(handle?.toLowerCase()!==source.toLowerCase())return null;
 }else if(source!==id)return null;
 const header=object(object(data.header).pageHeaderRenderer);
 const model=object(object(header.content).pageHeaderViewModel);
 const rows=object(object(model.metadata).contentMetadataViewModel).metadataRows;
 const labels=list(rows).flatMap(row=>list(object(row).metadataParts).flatMap(part=>[
  object(object(part).text).content,object(part).accessibilityLabel,
 ]));
 return {channelId:id,title:typeof meta.title==='string'?meta.title.slice(0,256):id,
  videos:publicCount(labels,'video'),subscribers:publicCount(labels,'subscriber')};
}

/** Fixed host, no cookies or redirects. Coalesce simultaneous previews and cache failures briefly. */
function pageResolver<T>(fetcher:typeof fetch,path:(id:string)=>string|null,parse:(html:string,id:string)=>T|null,timeout:number){
 const cache=new Map<string,{until:number;value:T|null}>(),pending=new Map<string,Promise<T|null>>();
 return async(id:string):Promise<T|null>=>{
  const route=path(id);if(!route)return null;
  const hit=cache.get(id);if(hit&&hit.until>Date.now())return hit.value;
  if(pending.has(id))return pending.get(id)!;if(pending.size>=4)return null;
  const task=(async()=>{
   let response:Response|undefined;
   try{
    response=await fetcher('https://www.youtube.com/'+route,{redirect:'error',credentials:'omit',signal:AbortSignal.timeout(timeout),headers:{Accept:'text/html'}});
    if(!response.ok||!response.body||Number(response.headers.get('content-length')??0)>3_000_000)return null;
    const reader=response.body.getReader(),decoder=new TextDecoder();let html='',bytes=0;
    try{while(true){const part=await reader.read();if(part.done)break;bytes+=part.value.byteLength;if(bytes>3_000_000)return null;html+=decoder.decode(part.value,{stream:true});}html+=decoder.decode();return parse(html,id);}
    finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
   }catch{return null;}finally{await response?.body?.cancel().catch(()=>{});}
  })().then(value=>{if(cache.size>=100)cache.delete(cache.keys().next().value!);cache.set(id,{until:Date.now()+(value?45000:10000),value});return value;}).finally(()=>pending.delete(id));
  pending.set(id,task);return task;
 };
}

export function youtubePreviewResolver(fetcher:typeof fetch=fetch){
 return pageResolver(fetcher,id=>YOUTUBE_VIDEO_ID.test(id)?`watch?v=${id}&hl=en`:null,parseYoutubePreview,6000);
}

export function youtubeChannelPreviewResolver(fetcher:typeof fetch=fetch){
 return pageResolver(fetcher,source=>{
  if(YOUTUBE_CHANNEL_ID.test(source))return `channel/${source}?hl=en`;
  if(source.startsWith('@')&&parseChannelSource(source)===source)return `@${encodeURIComponent(source.slice(1))}?hl=en`;
  return null;
 },parseYoutubeChannelPreview,2500);
}
