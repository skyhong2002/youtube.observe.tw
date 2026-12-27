import {it,expect,vi} from 'vitest';
import {parseYoutubeChannelPreview,parseYoutubePreview,youtubeChannelPreviewResolver,youtubePreviewResolver} from '../src/manage/youtube-preview.js';
const id='abcdefghijk',channelId='UCabcdefghijklmnopqrstuv';
const page=(extra={},live={})=>'var ytInitialPlayerResponse = '+JSON.stringify({videoDetails:{videoId:id,title:'Title {"}',channelId,author:'Owner',...extra},microformat:{playerMicroformatRenderer:{liveBroadcastDetails:live}}})+';';
it('distinguishes current, upcoming, ended and ordinary content without using database absence',()=>{
 expect(parseYoutubePreview(page({isLiveContent:true},{isLiveNow:true}),id)?.broadcast).toBe('live');
 expect(parseYoutubePreview(page({isUpcoming:true}),id)?.broadcast).toBe('upcoming');
 expect(parseYoutubePreview(page({isLiveContent:true},{endTimestamp:'2026-11-15T00:00:00Z'}),id)?.broadcast).toBe('ended');
 expect(parseYoutubePreview(page(),id)?.broadcast).toBe('video');
 expect(parseYoutubePreview(page({isLiveContent:true}),id)?.broadcast).toBe('unknown');
 expect(parseYoutubePreview(page(),id)).toMatchObject({channelId,channelTitle:'Owner',title:'Title {"}'});
 expect(parseYoutubePreview(page(),'other123456')).toBeNull();
 expect(parseYoutubePreview('var ytInitialPlayerResponse = {nope;',id)).toBeNull();
 expect(parseYoutubePreview(page({channelId:'bad'}),id)).toBeNull();
});
it('bounds requests, coalesces in-flight lookups and caches successful responses',async()=>{
 const fetcher=vi.fn(async(_url:Parameters<typeof fetch>[0],_init?:RequestInit)=>new Response(page({isLive:true}))),resolve=youtubePreviewResolver(fetcher);
 const [a,b]=await Promise.all([resolve(id),resolve(id)]);expect(a).toEqual(b);expect(a?.broadcast).toBe('live');
 await resolve(id);expect(fetcher).toHaveBeenCalledTimes(1);
 expect(fetcher.mock.calls[0]?.[0]).toBe(`https://www.youtube.com/watch?v=${id}&hl=en`);
 expect(await resolve('https://evil.test')).toBeNull();expect(fetcher).toHaveBeenCalledTimes(1);
});
it('fails closed for unavailable, oversized and redirected provider replies',async()=>{
 for(const fetcher of [async()=>new Response('blocked',{status:403}),async()=>new Response('x'.repeat(3_000_001)),async()=>{throw Error('redirect');}])expect(await youtubePreviewResolver(fetcher)(id)).toBeNull();
});

const channelPage=(metadataParts:unknown[])=>'var ytInitialData = '+JSON.stringify({
 metadata:{channelMetadataRenderer:{externalId:channelId,title:'Owner',vanityChannelUrl:'http://www.youtube.com/@Owner'}},
 header:{pageHeaderRenderer:{content:{pageHeaderViewModel:{metadata:{contentMetadataViewModel:{metadataRows:[{metadataParts}]}}}}}},
 contents:{featured:{subscriberCountText:{simpleText:'999K subscribers'}}},
})+';';
it('reads the combined channel header accessibility label, never concatenated icon counts or featured channels',()=>{
 const html=channelPage([{text:{content:'@Owner'}},{text:{content:'91.9K1.7K'},accessibilityLabel:'91.9 thousand subscribers, 1.7K videos'}]);
 const result={channelId,title:'Owner',subscribers:{value:91900,approximate:true},videos:{value:1700,approximate:true}};
 expect(parseYoutubeChannelPreview(html,channelId)).toEqual(result);
 expect(parseYoutubeChannelPreview(html,'@owner')).toEqual(result);
 expect(parseYoutubeChannelPreview(html,'@other')).toBeNull();
 expect(parseYoutubeChannelPreview(html,channelId.toUpperCase())).toBeNull();
 expect(parseYoutubeChannelPreview(channelPage([]),channelId)).toMatchObject({subscribers:null,videos:null});
});
it('distinguishes exact, rounded, missing and zero counts from separate fields',()=>{
 const parse=(...texts:string[])=>parseYoutubeChannelPreview(channelPage(texts.map(content=>({text:{content}}))),channelId);
 expect(parse('1,234 videos','1.25M subscribers')).toMatchObject({videos:{value:1234,approximate:false},subscribers:{value:1250000,approximate:true}});
 expect(parse('0 videos','hidden')).toMatchObject({videos:{value:0,approximate:false},subscribers:null});
 expect(parse('1 subscriber','1 video')).toMatchObject({videos:{value:1},subscribers:{value:1}});
 expect(parse('-4 videos','999999999999999999999 subscribers')).toMatchObject({videos:null,subscribers:null});
});
it('only extracts counts present on the watch page for the player channel',()=>{
 const watch=(browseId:string,videoCountText?:unknown)=>page()+'var ytInitialData = '+JSON.stringify({contents:{twoColumnWatchNextResults:{results:{results:{contents:[
  {videoSecondaryInfoRenderer:{owner:{videoOwnerRenderer:{videoCountText,navigationEndpoint:{browseEndpoint:{browseId}},subscriberCountText:{simpleText:'91.9K subscribers'}}}}},
 ]}}}}});
 expect(parseYoutubePreview(watch(channelId),id)).toMatchObject({subscribers:{value:91900,approximate:true},videos:null});
 const videos={runs:[{text:'1,720'},{text:' videos'}]};
 expect(parseYoutubePreview(watch(channelId,videos),id)?.videos).toEqual({value:1720,approximate:false});
 expect(parseYoutubePreview(watch(channelId.toUpperCase(),videos),id)).toMatchObject({subscribers:null,videos:null});
});
it('bounds and caches channel requests and refuses non-channel paths',async()=>{
 const fetcher=vi.fn(async(_url:Parameters<typeof fetch>[0],_init?:RequestInit)=>new Response(channelPage([])));
 const resolve=youtubeChannelPreviewResolver(fetcher);
 for(const source of ['@abc/../../','@x?evil','https://example.com',id])expect(await resolve(source)).toBeNull();
 await Promise.all([resolve(channelId),resolve(channelId)]);await resolve(channelId);
 expect(fetcher).toHaveBeenCalledTimes(1);
 expect(fetcher).toHaveBeenCalledWith(`https://www.youtube.com/channel/${channelId}?hl=en`,expect.objectContaining({credentials:'omit',redirect:'error'}));
 await resolve('@Owner');expect(fetcher.mock.calls[1]?.[0]).toBe('https://www.youtube.com/@Owner?hl=en');
 const denied=vi.fn(async()=>new Response('no',{status:403})),blocked=youtubeChannelPreviewResolver(denied);
 expect(await blocked(channelId)).toBeNull();await blocked(channelId);expect(denied).toHaveBeenCalledTimes(1);
});
