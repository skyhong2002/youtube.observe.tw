import type {ToneEvidence} from './people.js';
import type {ChannelAvatar} from './media-assets.js';
/** An event title is unique within a daily model result. Regrouped sources can
 * repeat titles, so carry their original zero-based item as a second check. */
export interface ChannelEventLink {
    channelId: number;
    pk: number | string;
    event: string;
    item?: number;
    snapshot?: {dailyId: number; runId: string};
    topic?: string;
    condition?: string;
}
export function channelEventHref({channelId,pk,event,item,snapshot,topic,condition}:ChannelEventLink): string {
    const query = new URLSearchParams({pk:String(pk),event});
    if (item !== undefined) query.set('item',String(item));
    if (snapshot) {
        query.set('daily',String(snapshot.dailyId));
        query.set('snapshot',snapshot.runId);
    }
    if (topic) query.set('topic',topic);
    if (condition && condition !== 'all') query.set('condition',condition);
    return `/channels/${channelId}/ai/days?${query}`;
}
export interface ChannelEventDetail {
    date: string;
    channelId: number;
    channelAvatar?: ChannelAvatar | null;
    title: string;
    description: string;
    category: string;
    focus?: string;
    campEvidence?: string;
    angle: string;
    camp: string;
    people: string[];
    keywords: string[];
    places: string[];
    /** `analysisTitle` is the title in the published analysis' own input. It is absent when no such
     * input can be matched to this event, which says nothing about whether the title changed. */
    videos: {videoId:string; title:string|null; publishedAt?:string|null; status:string; analysisTitle?:string}[];
    evidence?: ToneEvidence[];
    invalidReferences: number;
    snapshot: boolean;
    /** Original snapshot channel name, or the current channel for stored reports. */
    channelTitle: string;
    related: {title:string; href:string; references:number}[];
}
