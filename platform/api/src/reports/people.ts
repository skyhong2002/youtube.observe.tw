import type {Reader} from '../db/client.js';
import {
    personLabel, mediaTones, type ChannelComparison, type ChannelDistribution, type ChannelInsights, type MediaTone,
    type PeopleEvent, type PeopleReport, type PeopleTrend, type PersonRanking, type PersonReport, type ToneCounts
} from '../../../shared/people.js';
import {readChannelIdentity, type ChannelIdentity} from './channel-identity.js';
import {peopleWindow, type PeopleWindow} from './people-sources.js';
import {BadQuery, bounded, positiveId, search, type Query} from './query.js';

const collator = new Intl.Collator('zh-Hant');

function pagination(q: Query) {
    return {offset: bounded(q.offset,0,0,100_000), limit: bounded(q.limit,20,1,50)};
}
function group<T>(items: T[], key: (item: T) => string | number) {
    const groups = new Map<string | number,T[]>();
    for (const item of items) {
        const label = key(item), bucket = groups.get(label);
        if (bucket) bucket.push(item);
        else groups.set(label,[item]);
    }
    return [...groups.values()];
}
function videoCount(events: PeopleEvent[]) {
    const ids = new Set<string>();
    for (const event of events) for (const video of event.videos) ids.add(video.videoId);
    return ids.size;
}
function countTones(events: PeopleEvent[], name?: string): ToneCounts {
    const counts: ToneCounts = {正面:0,負面:0,中立:0,混合:0,無法判斷:0};
    const pairs = new Set<string>();
    for (const event of events) for (const entry of event.evidence) {
        if (name && entry.name !== name) continue;
        const key = entry.videoId + ':' + entry.name;
        if (pairs.has(key)) continue;
        pairs.add(key);
        counts[entry.tone]++;
    }
    return counts;
}
function trend(window: PeopleWindow, events: PeopleEvent[], name?: string): PeopleTrend[] {
    const days = new Map(group(events,e => e.date).map(items => [items[0].date,items]));
    return window.dates.map(date => {
        if (!window.observed.has(date)) return {date,events:null,videos:null,tones:null};
        const bucket = days.get(date) ?? [];
        return {date,events:bucket.length,videos:videoCount(bucket),tones:countTones(bucket,name)};
    });
}
function person(window: PeopleWindow, events: PeopleEvent[], name: string): PersonRanking {
    return {
        name,events:events.length,videos:videoCount(events),channels:new Set(events.map(e => e.channelId)).size,
        latestDate:events[0]?.date ?? '',tones:countTones(events,name),trend:trend(window,events,name)
    };
}
const rankingKeys = ['name','events','videos','channels','latest','analysed'] as const;
function rankingOrder({sort:key = 'events', order = key === 'name' ? 'asc' : 'desc'}: Query) {
    const sort = rankingKeys.find(field => field === key);
    if (!sort || (order !== 'asc' && order !== 'desc')) throw new BadQuery('Invalid people ranking order.');
    return {sort, direction:order === 'asc' ? 1 : -1};
}
function rank(window: PeopleWindow, offset: number, limit: number, query = '', {sort,direction} = rankingOrder({})) {
    const groups = new Map<string,PeopleEvent[]>();
    const match = query.toLowerCase();
    for (const event of window.events) for (const name of event.people) {
        if (!name.toLowerCase().includes(match)) continue;
        const existing = groups.get(name);
        if (existing) existing.push(event);
        else groups.set(name,[event]);
    }
    // Use the same distinct counts as the detail view. Only build trends for the requested page.
    const sorted = [...groups].map(([name,events]) => ({
        name, events, videos:videoCount(events),
        channels:sort === 'channels' ? new Set(events.map(e => e.channelId)).size : 0,
        analysed:sort === 'analysed' ? Object.values(countTones(events,name)).reduce((n,count) => n+count,0) : 0,
    }));
    sorted.sort((a,b) => {
        const primary = sort === 'name' ? collator.compare(a.name,b.name)
            : sort === 'latest' ? a.events[0].date.localeCompare(b.events[0].date)
            : sort === 'events' ? a.events.length-b.events.length : a[sort]-b[sort];
        return direction*primary || b.events.length-a.events.length || b.videos-a.videos || collator.compare(a.name,b.name);
    });
    return {total:groups.size,ranking:sorted.slice(offset,offset+limit).map(r => person(window,r.events,r.name))};
}

export async function peopleReport(reader: Reader, q: Query = {}): Promise<PeopleReport> {
    search(q.q);
    const order = rankingOrder(q);
    const {offset,limit} = pagination(q);
    const window = await peopleWindow(reader,q);
    return {coverage:window.coverage,...rank(window,offset,limit,typeof q.q==='string'?q.q.trim():'',order),offset,limit};
}

export async function personReport(reader: Reader, name: string, q: Query = {}): Promise<PersonReport> {
    if (typeof name !== 'string' || !personLabel(name)) throw new BadQuery('Invalid person name.');
    const {offset,limit} = pagination(q);
    const channelId = q.channelId === undefined ? null : positiveId(q.channelId);
    if (q.tone !== undefined && !mediaTones.includes(q.tone as MediaTone)) throw new BadQuery('Invalid title tone.');
    const window = await peopleWindow(reader,q);
    const events = window.events.filter(e => e.people.includes(name));
    // A timeline filter must not change the denominator of the media comparison or trends.
    const media = group(events,e => e.channelId).map(items => ({
        channelId:items[0].channelId,channelTitle:items[0].channelTitle,events:items.length,
        videos:videoCount(items),tones:countTones(items,name)
    })).sort((a,b) => b.events-a.events || b.videos-a.videos || a.channelId-b.channelId);
    const matches = events.filter(e => (!channelId || e.channelId === channelId)
        && (!q.tone || e.evidence.some(entry => entry.name === name && entry.tone === q.tone)));
    const timeline = matches.slice(offset,offset+limit).map(e => ({
        ...e,evidence:e.evidence.filter(entry => entry.name === name && (!q.tone || entry.tone === q.tone))
    }));
    return {...person(window,events,name),coverage:window.coverage,media,timeline,total:matches.length,offset,limit};
}

// Conservative exact aliases only. Free-text reporting angles, especially references to multiple
// parties, never confer a political identity on the outlet, or turn into multiple votes.
const camps = new Map([
    ['民進黨','泛綠'],['民主進步黨','泛綠'],['泛綠','泛綠'],['綠營','泛綠'],
    ['國民黨','泛藍'],['中國國民黨','泛藍'],['泛藍','泛藍'],['藍營','泛藍'],
    ['民眾黨','泛白'],['台灣民眾黨','泛白'],['泛白','泛白'],['白營','泛白'],
    ['中共','泛紅'],['中國共產黨','泛紅'],['泛紅','泛紅']
]);
const angles = new Set(['台灣','中國','美國']);
const unspecified = new Set(['','無法判斷','不明','未知','未提及','不適用','無']);
const neutral = new Set(['中立','無特別陣營','無特定陣營','無明顯偏向']);
type Dimension = 'angle' | 'camp' | 'category';
function label(event: PeopleEvent, dimension: Dimension) {
    const raw = event[dimension];
    if (unspecified.has(raw)) return '無法判斷';
    if (dimension === 'category') return raw.length <= 100 ? raw : '其他描述';
    if (neutral.has(raw)) return '中立';
    const key = raw.replaceAll('臺','台').replace(/^偏向?/,'').replace(/(觀點|角度|立場|陣營)$/,'');
    return dimension === 'camp' ? (camps.get(key) ?? '其他描述') : (angles.has(key) ? key : '其他描述');
}
function distribution(events: PeopleEvent[], dimension: Dimension): ChannelDistribution[] {
    return group(events,e => label(e,dimension)).map(items => ({
        label:label(items[0],dimension),events:items.length,videos:videoCount(items)
    })).sort((a,b) => b.events-a.events || b.videos-a.videos || collator.compare(a.label,b.label));
}
function overview(events: PeopleEvent[]) {
    return {events:events.length,videos:videoCount(events),camps:distribution(events,'camp'),angles:distribution(events,'angle')};
}

export async function channelComparison(reader: Reader, q: Query = {}): Promise<ChannelComparison> {
    const window = await peopleWindow(reader,q);
    const channels = group(window.events,e => e.channelId).map(items => ({
        channelId:items[0].channelId,channelTitle:items[0].channelTitle,...overview(items)
    })).sort((a,b) => b.events-a.events || b.videos-a.videos || a.channelId-b.channelId);
    return {coverage:window.coverage,channels};
}

export async function channelInsights(reader: Reader, id: number, q: Query = {}, identity?: ChannelIdentity): Promise<ChannelInsights> {
    const {offset,limit} = pagination(q);
    const filters = (['angle','camp','category'] as const).filter(key => q[key] !== undefined);
    for (const key of filters) search(q[key]);
    const channel = identity ?? await readChannelIdentity(reader,id);
    const window = await peopleWindow(reader,q,id);
    const {events,coverage} = window;
    const matches = events.filter(e => filters.every(key => label(e,key) === q[key]));
    return {
        channelId:channel.id,channelTitle:channel.title,coverage,...overview(events),tones:countTones(events),categories:distribution(events,'category'),
        trend:trend(window,events),ranking:rank(window,0,30).ranking,
        timeline:matches.slice(offset,offset+limit),offset,limit,total:matches.length
    };
}
