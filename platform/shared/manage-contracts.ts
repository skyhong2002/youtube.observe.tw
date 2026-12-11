import type {ChannelAvatar} from './media-assets.js';
/** Wire contracts for the session-admin /manage overview tables. */
export type EditorialActivityKind='event'|'nomination'|'decision';
export interface AccountActivity {userId:number;follows:number;saves:number;apiKeys:number;feed:boolean;sessions:number;editorial:Record<EditorialActivityKind,number>;keywordReviews:number;roleChanges:number;lastActiveAt:string|null}
export interface AccountActivityList {activity:AccountActivity[];generatedAt:string}
export type ManagedChannelStatus='active'|'stale'|'quiet'|'empty'|'archived';
export interface ManagedChannel {channelId:number;channelTitle:string;youtubeChannelId:string;channelAvatar?:ChannelAvatar|null;status:ManagedChannelStatus;tags:number[];subscribers:number|null;videos:number|null;weekVideos:number;latestVideoAt:string|null;statsAt:string|null;addedAt:string|null}
export interface ManagedChannelList {channels:ManagedChannel[];tags:{id:number;name:string}[];generatedAt:string;quietDays:number;staleDays:number}
/** One YouTube Data API key (its own Google Cloud project), named by a non-secret fingerprint. */
export interface YoutubeQuotaKey {fingerprint:string;label:string|null;used:number;limit:number|null;exhausted:boolean}
export interface YoutubeQuotaDay {date:string;used:number;keys:Record<string,number>}
/** Units charged on the shared ledger for the current Pacific quota day (Google resets at Pacific midnight). */
export interface YoutubeQuotaStatus {quotaDate:string;resetsAt:string;shared:{used:number;limit:number;exhausted:boolean};comments:{used:number;limit:number};keys:YoutubeQuotaKey[];days:YoutubeQuotaDay[];generatedAt:string}
