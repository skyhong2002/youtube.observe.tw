/** YouTube abbreviates some public counts (e.g. 1.7K). Preserve that distinction. */
export interface YoutubePublicCount {value:number;approximate:boolean}
export interface YoutubeChannelPreview {
  channelId:string;
  title:string;
  videos:YoutubePublicCount|null;
  subscribers:YoutubePublicCount|null;
}
export interface YoutubeContentPreview {videoId:string;title:string;channelId:string;channelTitle:string;videos?:YoutubePublicCount|null;subscribers?:YoutubePublicCount|null;broadcast:'live'|'upcoming'|'ended'|'video'|'unknown'}
/** Administrator lookup reads source ingestion records, independently of public display cache refreshes. */
export type ContentKind = 'video' | 'live' | 'channel';
export interface ContentMatch { kind: ContentKind; id: string; title: string; channelId: number; href: string; retired?: boolean; youtubeChannelId?: string }
export interface ContentLookup {
  youtube?: YoutubeContentPreview | null;
  youtubeChannel?: YoutubeChannelPreview | null;
  source: string | null;
  videoId: string | null;
  channel: { channelId: number; youtubeChannelId: string; title: string; tags: number[]; archived: boolean } | null;
  video: { videoId: string; title: string; channelId: number; collectedAt: string | null } | null;
  live: { videoId: string; title: string; channelId: number; retired: boolean } | null;
  matches: ContentMatch[];
  generatedAt: string;
}
