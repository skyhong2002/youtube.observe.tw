import type {ChannelAvatar} from './media-assets.js';
/** Wire contracts for the session-admin /manage overview tables. */
export type EditorialActivityKind='event'|'nomination'|'decision';
export interface AccountActivity {userId:number;follows:number;saves:number;apiKeys:number;feed:boolean;sessions:number;editorial:Record<EditorialActivityKind,number>;keywordReviews:number;roleChanges:number;lastActiveAt:string|null}
export interface AccountActivityList {activity:AccountActivity[];generatedAt:string}
export type ManagedChannelStatus='active'|'stale'|'quiet'|'empty'|'archived';
export interface ManagedChannel {channelId:number;channelTitle:string;youtubeChannelId:string;channelAvatar?:ChannelAvatar|null;status:ManagedChannelStatus;tags:number[];subscribers:number|null;videos:number|null;weekVideos:number;latestVideoAt:string|null;statsAt:string|null;addedAt:string|null}
export interface ManagedChannelList {channels:ManagedChannel[];tags:{id:number;name:string}[];generatedAt:string;quietDays:number;staleDays:number}
export type DirectoryChannel=Omit<ManagedChannel,'status'|'latestVideoAt'|'weekVideos'>&{archived:boolean};
export interface ChannelDirectory {channels:DirectoryChannel[];tags:ManagedChannelList['tags'];generatedAt:string}
export interface ChannelUploads {uploads:Pick<ManagedChannel,'channelId'|'latestVideoAt'|'weekVideos'>[];generatedAt:string}
const DAY=86400000,QUIET_DAYS=30,STALE_DAYS=3;
export function channelStatus(row:{archived:boolean;latestVideoAt:string|null;statsAt:string|null},now:Date):ManagedChannelStatus{
 if(row.archived)return 'archived';if(!row.latestVideoAt)return 'empty';
 if(!row.statsAt||+now-Date.parse(row.statsAt)>STALE_DAYS*DAY)return 'stale';
 return +now-Date.parse(row.latestVideoAt)>QUIET_DAYS*DAY?'quiet':'active';
}
/** Only a successful upload report can distinguish a channel with no videos from missing statistics. */
export function withChannelUploads(directory:ChannelDirectory,report:ChannelUploads):ManagedChannelList{
 const byId=new Map(report.uploads.map(row=>[row.channelId,row])),now=new Date(report.generatedAt);
 const channels=directory.channels.map(({archived,...channel})=>{
  const upload=byId.get(channel.channelId),latestVideoAt=upload?.latestVideoAt??null;
  return {...channel,latestVideoAt,weekVideos:upload?.weekVideos??0,status:channelStatus({archived,latestVideoAt,statsAt:channel.statsAt},now)};
 });
 return {channels,tags:directory.tags,generatedAt:report.generatedAt,quietDays:QUIET_DAYS,staleDays:STALE_DAYS};
}
/** One YouTube Data API key (its own Google Cloud project), named by a non-secret fingerprint. */
export interface YoutubeQuotaKey {fingerprint:string;label:string|null;used:number;limit:number|null;exhausted:boolean}
export interface YoutubeQuotaDay {date:string;used:number;keys:Record<string,number>}
/** Units charged on the shared ledger for the current Pacific quota day (Google resets at Pacific midnight). */
export interface YoutubeQuotaStatus {quotaDate:string;resetsAt:string;shared:{used:number;limit:number;exhausted:boolean};comments:{used:number;limit:number};keys:YoutubeQuotaKey[];days:YoutubeQuotaDay[];generatedAt:string}
