/** OpenAPI 3.1 / JSON Schema 2020-12. These describe responses, not serializers. */
import {VIDEO_LIST_MAX} from '../../../shared/video-listing.js';
export type Schema = Record<string, unknown>;
export const ref = (name:string):Schema => ({$ref:`#/components/schemas/${name}`});
export const str:Schema={type:'string'}, num:Schema={type:'number'}, bool:Schema={type:'boolean'};
export const count:Schema={type:'integer',minimum:0}, nullableNumber:Schema={type:['number','null']};
export const nullableString:Schema={type:['string','null']};
export const time:Schema={type:'string',format:'date-time',pattern:'Z$',description:'UTC ISO 8601 instant ending in Z, e.g. 2026-10-11T16:00:00.000Z.'}, nullableTime:Schema={...time,type:['string','null']};
export const array=(items:Schema):Schema=>({type:'array',items});
export const object=(properties:Record<string,Schema>,required=Object.keys(properties)):Schema=>({type:'object',properties,required,additionalProperties:true});
export const enumString=(...values:string[]):Schema=>({type:'string',enum:values});
const quality=object({normalizedTags:count,rejectedTags:count,articlesWithRejectedTags:count});
const coverage:Schema={type:'object',additionalProperties:true,description:'Route-specific provenance, completeness and source-quality evidence; inspect the route description. Nested evidence is permitted.'};
const tag=object({id:{type:'integer'},name:str,kind:{const:'channel'}});
const collection=(item:Schema,extras:Record<string,Schema>={}):Schema=>object({rows:array(item),total:count,limit:{type:'integer',minimum:1},offset:count,...extras});
const video=object({id:str,channelId:{type:'integer'},youtubeChannelId:str,channelTitle:str,title:str,description:str,thumbnail:nullableString,publishedAt:nullableTime,views:nullableNumber,likes:nullableNumber,comments:nullableNumber,updatedAt:nullableTime,youtubeUrl:str});
const channel=object({id:{type:'integer'},youtubeId:str,title:str,thumbnail:nullableString,description:nullableString,publishedAt:nullableTime,youtubeUrl:str,
 ...Object.fromEntries(['views','subscribers','videoCount','weeklyViews','monthlyViews','weeklySubscribers','weeklyVideos','monthlySubscribers','monthlyVideos','estimatedWeeklyViews','estimatedMonthlyViews','monthlyEstimateGap','legacyGrowthPercent','averageWeeklyViewsPerVideo'].map(k=>[k,nullableNumber])),updatedAt:nullableTime,tags:array(ref('ChannelTag'))});
const live=object({...video.properties as Record<string,Schema>,currentViewers:num,todayPeak:num,allTimePeak:nullableNumber,startedAt:nullableTime,trend:array(object({time:time,value:num})),tags:array(ref('ChannelTag'))});
// Optional: categories of the channel that the live lists do not name.
(live.properties as Record<string,Schema>).otherTags={type:'integer',minimum:0};
const vocabularyTerm=object({key:str,term:str,articleCount:count,media:array(str),provenance:{const:'upstream-article-tag-origin-unspecified'}});
Object.assign(vocabularyTerm.properties as Record<string,Schema>,{countSource:{...enumString('active','news','evidence'),description:'Article counts refer to indexed articles (active), the rolling news pool (news), or the original evidence window (evidence).'},displayExclusion:nullableString,rankingEligibility:object({today:nullableString,week:nullableString})});
const keywordSummary=object({sourceQuality:quality,vocabularyCoverage:enumString('trend-vocabulary','observed-article-window','all-current-indexed-article-tags','unavailable'),vocabularyWindow:{anyOf:[object({since:time,until:time}),{type:'null'}]},source:{const:'https://tag.observe.tw'},version:nullableString,status:enumString('synchronized','not-synchronized','unavailable'),reason:nullableString,from:time,to:time,updatedAt:nullableTime,rows:array(object({key:str,term:str,videoCount:count,views:nullableNumber,unknownViewVideos:count})),sourceVideos:nullableNumber,freshVideos:nullableNumber,staleVideos:nullableNumber,unprocessedVideos:nullableNumber,metric:{const:'current-cumulative-views-of-window-published-videos'}},['vocabularyCoverage','vocabularyWindow','source','version','status','from','to','updatedAt','rows','sourceVideos','freshVideos','staleVideos','unprocessedVideos','metric']);
// Additive F2 fields stay optional so existing v1 fixtures and clients remain valid.
(video.properties as Record<string,Schema>).keywordEvidence={...array(object({term:str,field:enumString('title','description','caption'),snippet:str,start:count,end:count,snippetStart:count})),maxItems:3,description:'At most three fresh matching snippets for each of the first fifty keyword-result videos; offsets are UTF-16 positions in the original source. Absence means enrichment unavailable.'};
(vocabularyTerm.properties as Record<string,Schema>).displayExclusion={...nullableString,description:'Explainable display exclusion code; null means eligible. Original vocabulary terms and evidence are retained.'};
Object.assign(keywordSummary.properties as Record<string,Schema>,{
 rankingPool:{...object({status:enumString('available','unavailable')},['status']),description:'Exact publication-window tag news pool, early gate (two media each two articles). Available includes immutable provenance/checksum; unavailable includes reason/windows. Short window is rolling 24h, week is seven Taipei calendar dates. Rise/history reuse current qualified cohort.'},
 rankingMethod:{const:'youtube-channel-weighted-decay-v1',description:'Title weight 3, description-only weight 1; per-channel geometric decay 1, 0.5, 0.25…, with title matches first.'},
 riseMethod:{const:'equal-duration-heat-delta'},ruleVersion:enumString('exact-text-v1','youtube-quality-v2'),
 comparison:{anyOf:[object({from:time,to:time,complete:bool,minCoverage:{type:'number',minimum:0,maximum:1},sourceVideos:count,freshVideos:count,staleVideos:count,unprocessedVideos:count},['from','to','complete','sourceVideos','freshVideos','staleVideos','unprocessedVideos']),{type:'null'}]},
 exclusions:{anyOf:[object({scope:{const:'fresh-window-matched-terms'},terms:count,reasons:{type:'object',additionalProperties:count},policyCommit:str,youtubePolicyVersion:str}),{type:'null'}]},
});
const keywordRow=((keywordSummary.properties as Record<string,Schema>).rows.items as Schema).properties as Record<string,Schema>;
Object.assign(keywordRow,{
 sourceTerms:array(object({key:str,term:str})),heatScore:{...num,minimum:0},rise:{...nullableNumber,description:'Current minus prior equal-duration heat; null when either period lacks complete matching coverage.'},
 trend:array(object({date:{type:'string',format:'date'},heat:nullableNumber})),titleVideos:count,descriptionOnlyVideos:count,channelCount:count,
 knownViews:{...count,description:'Subtotal of measured cumulative views only, not the full total when views is null.'},measuredViewVideos:count,
 representativeVideoId:nullableString,thumbnail:nullableString,channel:{anyOf:[object({id:count,name:str,thumbnail:nullableString}),{type:'null'}]},
});
const launchSample=object({
 id:str,title:str,start:time,date:{type:'string',format:'date',description:'Taipei snapshot date.'},
 minAgeSeconds:{...count,description:'Inclusive lower age bound at local midnight.'},
 maxAgeSeconds:{...count,description:'Exclusive upper age bound at the next midnight.'},views:count,
});
/** Shared by the three daily prompt preview routes; the prompt's output contract itself stays open. */
const promptSteps=enumString('period','data_type','producer','active','condition','source_limit','title','unique_title','payload','events','event_name','event_unique','event_description','event_video_ids','event_videos');
const promptSourceCheck=object({
 channelId:{type:'integer',minimum:1},title:nullableString,included:bool,
 passed:{...array(promptSteps),description:'Conditions that hold, in checking order, up to the first that does not. Later conditions are not evaluated.'},
 failed:{anyOf:[promptSteps,{type:'null'}],description:'First condition that does not hold. Null when included, or when records changed while the preview was being read.'},
 records:{anyOf:[object({period:count,dataType:count,producer:count,active:count,dataTypes:array(str)}),{type:'null'}],description:'Records left after each condition: exact period, data type, system (CLI) producer, not deleted. Other producers are counted, never named.'},
 conditionTags:{type:['array','null'],items:{type:'integer'},description:'Channel category IDs. Null for condition all or without a category record.'},
 events:{anyOf:[object({total:count,named:count,unique:count,described:count,validVideoIds:count,qualified:count,maxVideos:count}),{type:'null'}],description:'Events left after each condition; maxVideos is the most videos cited by one event with valid IDs. Null when the summary was not read or cannot be parsed.'},
});
export const SCHEMAS:Record<string,Schema>={
 DailyPromptPreview:object({
  title:str,promptVersion:str,prompt:str,schema:{type:'object',additionalProperties:true},sourceCount:count,sourceLimit:{type:'integer',minimum:1},omitted:count,
  bounds:object({min:count,max:count}),blocked:nullableString,period:object({from:time,to:time}),
  media:array(object({channelId:{type:'integer'},title:str,sourcePk:str,videoCount:count,events:array(object({event:str,description:str,videoCount:count,keywords:array(str)}))})),
  omittedMedia:array(object({channelId:{type:'integer'},title:nullableString,sourcePk:str,reason:enumString('missing_title','duplicate_title','invalid_result','no_qualifying_events')})),
  sourceChecks:{...object({status:enumString('complete','unavailable'),truncated:{...bool,description:'More channels had records than are listed; an absent channel is then unknown.'},
   required:object({dataType:str,producer:str,condition:str,sourceLimit:{type:'integer',minimum:1},minimumVideos:{type:'integer',minimum:1}}),channels:array(promptSourceCheck)}),
   description:'Single-day previews only. Why each channel with a summary for the day is or is not in the prompt. With status complete and truncated false, an absent channel has no summary for exactly that day.'},
  updatedAt:nullableTime,notes:array(str),
 },['title','promptVersion','prompt','schema','sourceCount','sourceLimit','omitted','bounds','blocked','period','media','omittedMedia','updatedAt','notes']),
 VideoLaunch:object({
  id:str,kind:enumString('short','long','broadcast','unknown'),start:nullableTime,minimum:count,scanned:count,
  eligible:count,truncated:bool,reason:{enum:['deleted','unknown','missing-start','upcoming',null]},
  points:array(object({
   days:{enum:[1,2,3,7]},closed:bool,toleranceHours:count,
   target:{anyOf:[launchSample,{type:'null'}]},peers:array(launchSample),
   q1:nullableNumber,median:nullableNumber,q3:nullableNumber,
   percentile:{...nullableNumber,minimum:0,maximum:100,description:'Percentage below the target plus half of ties. Null without a target or enough samples.'},
  })),
 }),
 ReportMeta:object({schemaVersion:{const:1},requestedAt:time,updatedAt:nullableTime,timezone:{const:'Asia/Taipei'},source:enumString('mariadb','tag.observe.tw'),dataset:enumString('fixture','live','unknown'),coverage,warnings:array(str)}),
 ApiError:object({error:str,code:str},['error']),
 KeywordIllustration:object({keyword:str,source:{const:'https://tag.observe.tw'},status:enumString('available','disabled','unavailable'),illustration:{anyOf:[{type:'null'},object({kind:enumString('avatar','place','flag','logo','emoji'),label:str,image:nullableString,emoji:nullableString,attribution:{anyOf:[{type:'null'},object({pageUrl:str,license:nullableString,licenseUrl:nullableString,artist:nullableString})]}})]}}),
 KeywordIllustrations:object({source:{const:'https://tag.observe.tw'},status:enumString('available','disabled','unavailable'),pictures:{type:'object',description:'Keyed by byte-exact maintained tag; empty unless available.',additionalProperties:object({kind:enumString('avatar','place','flag','logo','emoji'),image:{...nullableString,description:'Same-origin /media/tag-illustrations path; null for emoji.'},emoji:nullableString,aspect:{type:['number','null'],minimum:0.25,maximum:8,description:'Width divided by height when supplied by the source.'}})}}),
 KeywordRelations:object({keyword:{type:'string',minLength:1,maxLength:60},source:{const:'https://tag.observe.tw'},sourceUrl:{type:'string',format:'uri'},status:enumString('available','disabled','unavailable'),reason:{type:['string','null'],enum:[null,'disabled','rate-limited','upstream-unavailable','invalid-contract','response-cap','timeout','upstream-busy','configuration']},tagId:nullableString,truncated:bool,retryAfterSeconds:{type:['integer','null'],minimum:1},relations:array(object({id:str,type:enumString('is-a','related','alias'),target:object({id:str,label:str,href:{type:'string',description:'Validated relative path on https://tag.observe.tw, not youtube.observe.tw.'}}),source:str,sourceDetail:str,createdAt:nullableTime,status:{const:'approved'},inherited:bool,depth:{type:'integer',minimum:1,maximum:256}}))}),
 LegacyApiError:object({error:object({code:str,message:str},['code'])}),
 ChannelTag:tag, Video:video, Channel:channel, Live:live,
 VideoCollection:object({rows:array(ref('Video')),total:{type:['integer','null'],minimum:0},limit:{type:'integer',minimum:1,maximum:VIDEO_LIST_MAX},offset:count,hasNext:bool,totalStatus:enumString('exact','not-computed','unavailable'),nextCursor:nullableString,evidenceCoverage:coverage},['rows','total','limit','offset','hasNext','totalStatus']),
 ChannelCollection:collection(ref('Channel'),{ranking:object({column:enumString('viewCount','subscriberCount','videoCount','view_week','view_month','views_pred_week','views_pred_month','sub_week','sub_month','video_week','video_month'),scope:enumString('directory','tag'),min:nullableNumber,minMetric:enumString('views','subscribers')})}),
 LiveCollection:collection(ref('Live')),
 UpcomingLive:object({
  rows:{...array(object({id:{type:'string',pattern:'^[A-Za-z0-9_-]{11}$'},title:str,channelId:{type:['integer','null'],minimum:1},channelTitle:str,scheduledAt:time,updatedAt:nullableTime})),maxItems:50},
  through:{...time,description:'Inclusive end of the seven-day schedule window.'},
  hasMore:{...bool,description:'More than 50 broadcasts were scheduled in the window.'},
 }),
 Tag:object({...tag.properties as Record<string,Schema>,channels:count,weeklyViews:num,average:num,median:num}),
 TagCollection:collection(ref('Tag')),
 VocabularyTerm:vocabularyTerm,
 Vocabulary:object({rows:array(ref('VocabularyTerm')),total:count,limit:count,offset:count,version:nullableString,source:{const:'https://tag.observe.tw'},attribution:str,window:{anyOf:[object({since:time,until:time}),{type:'null'}]},publishedAt:nullableTime,coverage:enumString('observed-article-window','all-current-indexed-article-tags','trend-vocabulary'),trendSources:object({base:str,active:str,generatedAt:time,checksum:str,news:str,newsWindow:object({since:time,until:time}),newsChecksum:str}),upstreamSnapshotConsistent:bool,sourceQuality:quality},['rows','total','limit','offset','version','source','attribution','window','publishedAt','coverage','upstreamSnapshotConsistent']),
 VideoTagEvidence:object({videoId:str,version:nullableString,status:enumString('not-synchronized','not-matched','matched','stale'),matchedAt:nullableTime,source:{const:'https://tag.observe.tw'},rows:array(object({key:str,term:str,field:str,start:count,end:count,text:str,snippet:str,snippetStart:count,ruleVersion:str}))}),
 ChannelDetail:object({channel:ref('Channel'),videos:array(ref('Video')),trendAvailable:bool,aiSummary:ref('Report'),dailySummary:ref('Report'),nameHistory:{type:['array','null'],items:object({title:str,observedAt:time,avatar:{anyOf:[{type:'null'},object({url:str,revision:str,width:{const:192},height:{const:192},cachedAt:time})]}}),description:'Observed channel names, newest first (at most 50; empty until a rename is observed). observedAt is when the name was first seen (channel registration for the oldest, otherwise the statistics sweep that noticed it), not when YouTube applied it. avatar is the logo cached while that name was current. Null when not provisioned.'}},['channel','videos','trendAvailable','aiSummary','dailySummary']),
 VideoDetail:object({video:ref('Video'),durationSeconds:nullableNumber,captionAvailable:{type:['boolean','null']},history:array(object({date:str,views:nullableNumber,likes:nullableNumber,comments:nullableNumber,measured:{const:true}})),liveHistory:array(object({time:time,viewers:num,measured:{const:true}})),livePeak:nullableNumber,commentSummary:{type:'object',additionalProperties:true,description:'See the video analytics contract; fields are not fully described by this schema.'}}),
 Home:object({summary:object({channels:count,videos:count,weeklyViews:num,liveChannels:count,liveViewers:num}),channels:array(ref('Channel')),tags:array(ref('Tag')),live:array(ref('Live')),events:array({type:'object',additionalProperties:true,description:'AI topic presentation; inspect evidence and unresolvedReferences.'}),aiDate:nullableString,exploration:object({keywords:keywordSummary,keywordToday:keywordSummary,categories:object({status:enumString('available','unavailable'),reason:nullableString,rows:array(ref('Tag')),summary:object({visibleCategories:nullableNumber,channelMemberships:nullableNumber,uniqueChannels:nullableNumber,weeklyViews:nullableNumber,overlapping:{const:true}}),updatedAt:nullableTime,minimumWeeklyViews:{const:10}})})}),
 Report:object({title:str,columns:array(object({key:str,label:str,kind:enumString('text','number','date','datetime','percent'),unit:str},['key','label'])),rows:array({type:'object',additionalProperties:{anyOf:[{type:['string','number','boolean','null']},object({value:{type:['string','number','boolean','null']},href:str,detail:str},['value'])]}}),total:count,limit:count,offset:count,updatedAt:nullableTime,storedDates:{...object({from:{type:['string','null'],format:'date'},to:{type:['string','null'],format:'date'}},['from','to']),description:'Only on a report whose whole period has no value: the first and last date with a stored row for the same conditions, both null when nothing is stored. Absent when it could not be read in time.'}},['title','columns','rows','total','limit','offset']),
 RouteInventory:object({routes:array(str),readOnly:{const:true}}),
 FilterOptions:object({kind:enumString('tags','channels'),rows:array(object({id:{type:'string',pattern:'^[0-9]+$'},label:str})),hasMore:bool,missingIds:array(str)}),
 ApiIndex:object({name:str,version:str,docs:str,openapi:str,endpoints:array(object({method:{const:'GET'},path:str,operationId:str,tag:str,summary:str,schemaCoverage:enumString('detailed','partial','envelope-only','legacy-wire')}))}),
 ApiAvailability:object({status:enumString('ok','degraded'),scope:{const:'api_availability'},checkedAt:time,services:array(object({id:{const:'reports'},status:enumString('ok','unavailable')})),endpoints:array(object({method:{const:'GET'},path:str}))}),
};
export const envelope=(data:Schema):Schema=>object({data,meta:ref('ReportMeta')});
