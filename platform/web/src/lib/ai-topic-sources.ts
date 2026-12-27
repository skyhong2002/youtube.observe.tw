import type {AiDaysData,EventEvidence,TopicRow,VideoRow} from "../../../api/src/contracts";

/** Units on the AI pages: 「則」 is a channel event, 「次」 a citation (one video cited by two
 * events is two), 「支」 a distinct video. Everything here is counted from the cited IDs. */
const VIDEO_ID=/^[A-Za-z0-9_-]{11}$/;
type Cited=Pick<EventEvidence,"videoIds"|"withheldVideoReferenceCount"|"invalidReferenceCount">;
export interface CitationTally {references:number;distinct:number|null;invalid:number}

/** `distinct` is null when the API withheld the ID list: the overlap cannot be known then. */
export function citationTally(evidence:Cited[]):CitationTally{
    const ids=evidence.flatMap(e=>e.videoIds),withheld=evidence.reduce((n,e)=>n+(e.withheldVideoReferenceCount??0),0);
    return {
        references:ids.length+withheld,
        distinct:withheld?null:new Set(ids.filter(id=>VIDEO_ID.test(id))).size,
        invalid:ids.filter(id=>!VIDEO_ID.test(id)).length+evidence.reduce((n,e)=>n+(e.invalidReferenceCount??0),0),
    };
}
/** Stored topics carry their citation total in videoCount; regrouped ones carry distinct videos there. */
export function topicTally(topic:Pick<TopicRow,"evidence"|"videoCount"|"grouping">):CitationTally{
    const tally=citationTally(topic.evidence);
    return topic.grouping?{...tally,distinct:topic.videoCount}:{...tally,references:topic.videoCount};
}

/** Channels and distinct videos the topics cite together. A video cited by two topics is one video. */
export function adoptedSources(topics:TopicRow[]):{channels:number;videos:number|null}{
    const evidence=topics.flatMap(t=>t.evidence);
    return {
        channels:new Set(evidence.map(e=>e.channelId)).size,
        videos:topics.length===1?topicTally(topics[0]!).distinct:citationTally(evidence).distinct,
    };
}

/** What the two-video threshold does on the daily page: it filters the statistics and what a prompt
 * reads, not the citations of the topics shown. Only a snapshot's own input was already limited to events over it. */
export function thresholdNote({condition,lineage}:Pick<AiDaysData,"condition"|"lineage">):string|null{
    if((condition||"all")!=="all")return null;
    return lineage?.state==="immutable-snapshot"?"這份彙整產生時，只採用引用至少 2 支影片的事件。"
        :"2 支影片的門檻只用於這項統計和提示詞選材，議題仍可引用未達門檻的事件。";
}

export interface ChannelCoverage {
    channelId:number;title:string;avatar:EventEvidence["channelAvatar"];
    topics:{id:string;index:number;title:string;references:number}[];
}
/** Which channels each topic cites, by channel ID. References that match no channel summary are
 * left out: a bare name does not establish which channel it is. */
export function channelCoverage(topics:TopicRow[]):ChannelCoverage[]{
    const channels=new Map<number,ChannelCoverage>();
    topics.forEach((topic,index)=>{
        for(const e of topic.evidence){
            let channel=channels.get(e.channelId);
            if(!channel)channels.set(e.channelId,channel={channelId:e.channelId,title:e.channelTitle,avatar:e.channelAvatar,topics:[]});
            let entry=channel.topics.find(t=>t.id===topic.id);
            if(!entry)channel.topics.push(entry={id:topic.id,index,title:topic.title,references:0});
            entry.references+=citationTally([e]).references;
        }
    });
    return [...channels.values()].sort((a,b)=>b.topics.length-a.topics.length);
}
/** Channels cited by the day's other topics but not by this one. A name among this topic's
 * unresolved references may be that very channel, so it is not reported as missing. */
export function channelsNotCited(topic:TopicRow,coverage:ChannelCoverage[]):ChannelCoverage[]{
    const cited=new Set(topic.evidence.map(e=>e.channelId)),unresolved=new Set(topic.unresolvedReferences.map(r=>r.channelTitle));
    return coverage.filter(c=>!cited.has(c.channelId)&&!unresolved.has(c.title));
}

export interface SourceVideo {videoId:string;title:string|null;publishedAt:string|null;state:"verified"|"unmatched"|"invalid";repeated:boolean}
/** The cited videos of each event. Only a stored video of that same channel gets a title and a link. */
export function sourceVideos(evidence:EventEvidence[],videos:Pick<VideoRow,"id"|"channelId"|"title"|"publishedAt">[]):SourceVideo[][]{
    const local=new Map(videos.map(v=>[v.id,v])),uses=new Map<string,number>();
    for(const id of evidence.flatMap(e=>e.videoIds))uses.set(id,(uses.get(id)??0)+1);
    return evidence.map(e=>e.videoIds.map(videoId=>{
        const video=local.get(videoId),verified=video?.channelId===e.channelId&&VIDEO_ID.test(videoId);
        return {
            videoId,title:verified?video!.title||videoId:null,publishedAt:verified?video!.publishedAt:null,
            state:verified?"verified":VIDEO_ID.test(videoId)?"unmatched":"invalid",repeated:uses.get(videoId)!>1,
        };
    }));
}
