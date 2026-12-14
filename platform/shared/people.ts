import type {ChannelAvatar} from './media-assets.js';

/** Published oneday channel analyses. A video citation is not necessarily a direct mention. */
export const mediaTones = ['正面','負面','中立','混合','無法判斷'] as const;
export type MediaTone = typeof mediaTones[number];
export type ToneCounts = Record<MediaTone, number>;

export interface PeopleCoverage {
    from: string;
    to: string;
    days: number;
    observedDays: number;
    channels: number;
    sources: number;
    withheldSources: number;
    unresolvedVideos: number;
    updatedAt: string | null;
}
export interface PeopleTrend {
    date: string;
    // null = no published analysis that day. Zero = no matching event in observed sources.
    events: number | null;
    videos: number | null;
    tones: ToneCounts | null;
}
export interface PersonRanking {
    name: string;
    events: number;
    videos: number;
    channels: number;
    latestDate: string;
    tones: ToneCounts;
    trend: PeopleTrend[];
}
export interface PeopleMedia {
    channelId: number;
    channelTitle: string;
    channelAvatar?: ChannelAvatar | null;
    events: number;
    videos: number;
    tones: ToneCounts;
}
export interface ToneEvidence {
    name: string;
    videoId: string;
    tone: MediaTone;
    confidence: '高' | '中' | '低';
    excerpt: string;
    reason?: string;
    version: 'title-tone-v1';
}
export interface PeopleEvent {
    date: string;
    channelId: number;
    channelTitle: string;
    channelAvatar?: ChannelAvatar | null;
    title: string;
    description: string;
    category: string;
    camp: string;
    focus?: string;
    campEvidence?: string;
    angle: string;
    people: string[];
    href: string;
    model: string | null;
    videos: {videoId: string; title: string}[];
    evidence: ToneEvidence[];
}
export interface PeopleReport {
    coverage: PeopleCoverage;
    ranking: PersonRanking[];
    total: number;
    offset: number;
    limit: number;
}
export interface PersonReport extends PersonRanking {
    coverage: PeopleCoverage;
    media: PeopleMedia[];
    timeline: PeopleEvent[];
    total: number; // timeline events after optional channelId and tone filters
    offset: number;
    limit: number;
}
export interface ChannelDistribution {
    label: string;
    events: number;
    videos: number;
}
export interface ChannelInsights {
    tones: ToneCounts;
    channelId: number;
    channelTitle: string;
    channelAvatar?: ChannelAvatar | null;
    coverage: PeopleCoverage;
    events: number;
    videos: number;
    trend: PeopleTrend[];
    angles: ChannelDistribution[];
    camps: ChannelDistribution[];
    categories: ChannelDistribution[];
    ranking: PersonRanking[]; // top 30 by events
    timeline: PeopleEvent[];
    total: number;
    offset: number;
    limit: number;
}
export interface ChannelComparison {
    coverage: PeopleCoverage;
    channels: Pick<ChannelInsights, 'channelId' | 'channelTitle' | 'channelAvatar' | 'events' | 'videos' | 'camps' | 'angles'>[];
}
export const mediaToneReasons = {
    標題肯定: '正面', 標題批評: '負面', 事實陳述: '中立',
    褒貶並陳: '混合', 轉述或引言: '無法判斷', 證據不足: '無法判斷',
} as const satisfies Record<string, MediaTone>;

// Preserve public figures excluded by the separate historical presenter ranking. These reports
// use exact source labels, without silently combining homonyms or inventing canonical IDs.
const generic = new Set(['未知','農民','無特殊人物','無','不明','交通部官員','警方','居民','未提及','無法判斷','無特定人物','不適用','無人物','無相關人物']);
export function personLabel(name: string) {
    return name.length > 0 && name.length <= 100 && name.trim() === name && !generic.has(name)
        && name !== '.' && name !== '..' && !/[\x00-\x1f\x7f/\\?#]/u.test(name) && !/\p{Cs}/u.test(name);
}
