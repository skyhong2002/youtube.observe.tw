import {trendRoute,shiftTrendDate} from '../../../shared/trend-settings';
import type {ReportMeta,Search} from './api';
import {groupDefinitions} from '../../../api/src/reports/group-definitions';
import {COMMENTS_PUBLISHED} from './comments-launch';
import {LIVE_NEWS_SCOPE} from './site-nav';
export type ReportTab={href:string;label:string};
const taxonomy=['tagid','or','not'];
const period=['from','to'];
const liveGroupHours=/^\/live\/groups\/[^/]+\/hours$/;
/** All paths are canonical URI-encoded URLs from the catch-all page boundary. */
const decodeSegment=(value:string)=>{try{return decodeURIComponent(value);}catch{return value;}};
const scalar=(value:Search[string])=>typeof value==='string'?value:undefined;
/** Whitelist scope by destination. days/hours/type/min/sort have different units
 * across families, so route-specific controls are carried only on the same page. */
function scopeKeys(path:string):string[]{
 if(/^\/keywords\/[^/]+\/videos$/.test(path))return [...taxonomy,...period,'since','until','rankingPool','q','channelId','channelIds'];
 if(/^\/ai\/(days(?:\/\d{4}-\d{2}-\d{2}(?:\/[^/]+)?)?|hours|days\/prompt)$/.test(path))return ['date','condition'];
 if(path==='/ai/aspects')return ['date'];
 if(path==='/ai/periods')return [...period,'condition'];
 if(/^\/channels\/\d+\/prompt$/.test(path))return ['date'];
 if(/^\/channels\/\d+\/ai$/.test(path))return [];
 if(/^\/channels\/\d+\/(ai\/days|people|insights)$/.test(path))return ['date'];
 if(/^\/channels\/\d+\/trends$/.test(path))return period;
 if(/^\/channels(?:\/\d+)?$/.test(path)||/^\/tags\/\d+\/channels$/.test(path))return [...taxonomy,'q'];
 if(/(?:^\/videos$|^\/channels\/\d+\/videos$|^\/(?:tags|keywords)(?:\/[^/]+)?\/videos$)/.test(path))return [...taxonomy,...period,'q','channelId','channelIds'];
 if(path==='/live/current')return [...taxonomy,'q'];
 if(/^\/tags(?:\/\d+)?\/live\/videos$/.test(path))return [...taxonomy,...period,'q','date','days'];
 // The default group hourly link uses one date. Explicit trend ranges are added below.
 if(liveGroupHours.test(path))return ['date'];
 // Daily trends compare fixed groups and reject channel/text filters.
 if(path==='/live/trends/daily')return period;
 if(path==='/live/tags')return [...taxonomy,...period];
 if(/^\/live\/(days|periods|hours|channels|tags|continuous|trends\/daily)/.test(path))return [...taxonomy,...period,'q'];
 if(path==='/tags/compare')return [...taxonomy,...period,'tags'];
 if(/^\/(?:tags|keywords)\//.test(path))return [...taxonomy,...period];
 if(/^\/groups\/[^/]+\/(ranking|trends|live)$/.test(path))return period;
 return [];
}
function samePageKeys(path:string):string[]{
 if(path==='/live/channels'||path==='/live/days'||path==='/live/periods')return ['date','days'];
 if(path==='/live/hours'||path==='/live/tags')return ['days','today','type'];
 if(path==='/live/continuous')return ['date','days','today','hours'];
 if(/^\/channels\/\d+\/ai$/.test(path))return []; // This tab always returns to the overview, not its legacy daily alias.
 if(/^\/tags(?:\/\d+)?\/live\/videos$/.test(path))return [];
 if(/\/videos$/.test(path)||path==='/videos')return ['column','hours','days','min'];
 if(path==='/channels'||/\/channels$/.test(path))return ['column','min'];
 if(/^\/channels\/\d+\/trends$/.test(path))return ['mode','orig','each','videos','days','all'];
 if(path==='/live/current')return ['hours'];
 if(liveGroupHours.test(path))return ['type'];
 if(path==='/live/trends/daily')return ['days','today','type','group'];
 if(path==='/ai/aspects')return ['days','by'];
 if(path.startsWith('/ai/'))return ['type','month','date','condition','event','pk'];
 return ['days','today','type','diff','view','tags','group','pk','sourceLimit','hours','min'];
}
export function reportHref(target:string,search:Search={},source=target):string{
 // Channel aggregates give a single date priority over stale range fields.
 if(source==='/live/channels'&&target!==source){const date=scalar(search.date);if(date&&/^\d{4}-\d{2}-\d{2}$/.test(date))search={...search,from:date,to:date};}
 if(target!==source&&/^\/tags(?:\/\d+)?\/trends$/.test(source)){
  const from=scalar(search.from),to=scalar(search.to);
  // Tag trends accept reversed boundaries; sibling reports require ordered dates.
  if(from&&to&&from!=='year'&&from>to)search={...search,from:to,to:from};
 }
 const params=new URLSearchParams(),keys=[...scopeKeys(target),...(target===source?samePageKeys(target):[])];
 if(trendRoute(target)&&trendRoute(source)){
  keys.push('window','aggregation');
  if(search.window&&liveGroupHours.test(target)){
   keys.push(...period);
   if(/^\/groups\/[^/]+\/trends$/.test(source)&&typeof search.from==='string'&&search.from!==search.to&&/^\d{4}-\d\d-\d\d$/.test(search.from)&&Number.isFinite(Date.parse(search.from)))
    search={...search,from:shiftTrendDate(search.from,1)};
  }
  if(search.window&&/^\/live\/videos\/[^/]+\/trend$/.test(target))keys.push(...period);
 }
 for(const key of new Set(keys)){const value=scalar(search[key]);if(value!==undefined&&value!=='')params.set(key,value);}
 if(search.window&&target!==source&&/^\/keywords\/[^/]+\/(groups|live)\/trends$/.test(target)&&source.startsWith('/keywords/')){
  const group=scalar(search.group)??scalar(search.view);
  if(group&&Object.hasOwn(groupDefinitions,group))params.set(target.endsWith('/live/trends')?'group':'view',group);
  const type=scalar(search.type);
  if(type==='tags_video'||type==='tags_views')params.set('type',type);
 }
 if(search.window&&target!==source&&target==='/live/trends/daily'&&params.has('to'))params.set('today','1');
 // The hourly group report accepts only its own count/views metric.
 if(liveGroupHours.test(target)&&!['count','views'].includes(params.get('type')??'count'))params.delete('type');
 // A selected day is a one-day period when moving to an interval report.
 if(target!==source&&keys.includes('from')&&keys.includes('to')&&!params.has('from')&&!params.has('to')){const date=scalar(search.date);if(date&&/^\d{4}-\d{2}-\d{2}$/.test(date)){params.set('from',date);params.set('to',date);}}
 // Single-day views retain the endpoint of an explicitly selected interval.
 if(target!==source&&keys.includes('date')&&!params.has('date')&&!params.has('from')){const date=scalar(search.to);if(date&&/^\d{4}-\d{2}-\d{2}$/.test(date))params.set('date',date);}
 // Live reports have different date budgets. On an incompatible transition,
 // show the selected endpoint day rather than generate a rejected URL.
 if(target!==source&&/^\/live\//.test(target)&&keys.includes('from')){
  if(target!=='/live/trends/daily'&&params.get('from')==='year')params.delete('from');
  const from=params.get('from'),to=params.get('to');
  const maxSpan=liveGroupHours.test(target)?89:target==='/live/hours'?(params.has('window')?89:31):['/live/days','/live/periods','/live/continuous'].includes(target)?89:target==='/live/tags'?90:366;
  if(from&&to&&Date.parse(to)-Date.parse(from)>maxSpan*86400000)params.set('from',to);
  if(to&&!from&&['/live/days','/live/periods'].includes(target))params.set('from',to);
  if(from&&!to)params.set('to',from);
 }
 if(target!==source&&/^\/tags(?:\/\d+)?\/trends$/.test(source)){
  if(!/^\/tags(?:\/\d+)?\/trends$/.test(target)&&params.get('from')==='year')params.delete('from');
  const from=params.get('from'),to=params.get('to');
  if(/^\/tags(?:\/\d+)?\/days$/.test(target)&&from&&to&&Date.parse(to)-Date.parse(from)>90*86400000)params.set('from',to);
 }
 return target+(params.size?'?'+params.toString():'');
}
export function eventTabs(path:string,search:Search):ReportTab[]{
 const daily=path.match(/^\/ai\/days\/(\d+)\/events(?:\/history)?$/),event=path.match(/^\/ai\/events\/(\d+)(?:\/(people|wall|history))?$/);
 if(!daily&&!event)return [];
 const id=(daily??event)![1]!,title=scalar(search.event)?.trim()||undefined,query=title?'?'+new URLSearchParams({event:title}):'',byDaily=!!daily||!!title;
 const base=byDaily?`/ai/days/${id}/events`:`/ai/events/${id}`;
 return [{href:base+query,label:'議題分析'},{href:base+'/history'+query,label:'跨日來源脈絡'},{href:`/ai/events/${id}/people${query}`,label:'人物觀點'},{href:`/ai/events/${id}/wall${query}`,label:'來源影片牆'}];
}
export function familyTabs(path:string,search:Search={},coverage?:ReportMeta['coverage']):ReportTab[]{
 const event=eventTabs(path,search);if(event.length)return event;
 const dated=path.match(/^\/ai\/days\/(\d{4}-\d{2}-\d{2})(?:\/([^/]+))?/);if(dated)search={...search,date:dated[1],...(dated[2]&&dated[2]!=='prompt'?{condition:decodeSegment(dated[2])}:{})};
 const liveDate=path.match(/^\/live\/days\/(\d{4}-\d{2}-\d{2})$/),channelDate=path.match(/^\/channels\/\d+\/ai\/days\/(\d{4}-\d{2}-\d{2})$/);if(liveDate)search={...search,from:liveDate[1],to:liveDate[1]};if(channelDate)search={...search,date:channelDate[1]};
 const [,family,id]=path.split('/');let base='',parts:[string,string][]=[];
 if(family==='channels'&&/^\d+$/.test(id??'')){base=`/channels/${id}`;const hideProfile=coverage?.channelId===Number(id)&&coverage.channelProfileAvailable===false;parts=[...(hideProfile?[]:[['','概覽'] as [string,string]]),['videos','影片'],...(COMMENTS_PUBLISHED?[['comments','留言'] as [string,string]]:[]),['cloud','文字雲'],['trends','趨勢'],['people','人物'],['insights','報導分析'],['ai/days','AI 重點整理'],['prompt','AI 讀取資料']];}
 if(family==='tags'){base=/^\d+$/.test(id??'')?`/tags/${id}`:'/tags';parts=[...(base==='/tags'?[]:[['channels','頻道'] as [string,string]]),['videos','影片'],...(COMMENTS_PUBLISHED?[['comments','留言'] as [string,string]]:[]),['cloud','文字雲'],['days','逐日'],['trends','趨勢']];}
 if(family==='keywords'&&id){base=`/keywords/${id}`;parts=[['videos','影片'],['cloud','文字雲'],['days','逐日'],['groups/trends','群組趨勢'],['live/trends','直播趨勢']];}
 if(family==='groups'&&id){base=`/groups/${id}`;parts=[['','群組內容'],...(Object.hasOwn(groupDefinitions,id)?[['ranking','排行'],['trends','趨勢']] as [string,string][]:[])];}
 if(family==='live'){base='/live';parts=[['current','最新觀測排行'],['upcoming','直播預告'],['days','每日直播排行'],['periods','期間排行'],['hours','逐時趨勢'],['channels','頻道排行'],['tags','直播詞彙'],['continuous','連續直播'],['trends/daily','每日趨勢'],['walls/news','直播電視牆']];}
 if(family==='ai'){base='/ai';parts=[['days','每日議題'],['hours','分時事件'],['periods','跨日議題'],['aspects','觀點比較'],['days/prompt','AI 讀取資料']];}
 // The wall's family link follows the current variant. Its own switcher
 // still distinguishes the three walls, including when deep-linked.
 if(family==='live'){
  if(/^\/live\/walls\/(china|alternate)$/.test(path))parts=parts.map(([part,label])=>[part==='walls/news'?path.slice(6):part,label]);
  if(liveGroupHours.test(path))parts.push([path.slice(6),'群組逐時']);
  if(/^\/live\/videos\/[^/]+\/trend$/.test(path))parts.push([path.slice(6),'單支直播趨勢']);
 }
 if(family==='tags'&&path===base+'/live/videos')parts.push(['live/videos','直播來源']);
 const tabs=parts.map(([part,label])=>({href:reportHref(base+(part?'/'+part:''),search,path),label}));
 // /groups/:name/live has content tag-set semantics; taxonomy groups link to their hourly live report.
 if(family==='groups'&&id&&Object.hasOwn(groupDefinitions,id))tabs.push({href:reportHref(`/live/groups/${encodeURIComponent(id)}/hours`,search,path),label:'每小時直播'});
 if(family==='keywords'&&id)tabs.push({href:'/compare/titles',label:'標題寫法'});
 if(family==='tags'||family==='keywords'&&id)tabs.push({href:reportHref('/tags/compare',{...search,...(family==='keywords'?{tags:decodeSegment(id!)}:/^\d+$/.test(id??'')?{tagid:[...new Set([id!,...(scalar(search.tagid)||'').split(',').filter(Boolean)])].join(',')}:{})},path),label:'詞彙比較'});
 return tabs;
}
/** Original live.php scopes (nav_live.php): the main menu opens LIVE_NEWS_SCOPE; 全台灣／個人社論 are fixed tag sets. */
const livePresets:{label:string;scope:string;lead:string}[]=[
 {label:'新聞政治頻道',scope:LIVE_NEWS_SCOPE,lead:'社論、政治人物、電視台、新聞、政黨、廣播頻道'},
 {label:'全台灣',scope:'not=11,33,36,59,99,100',lead:'全台灣頻道'},
 {label:'個人社論',scope:'tagid=1&not=2,9,10,12,13,33,36,81',lead:'個人社論頻道'},
 {label:'全部頻道',scope:'',lead:''},
];
const liveScope=(search:Search)=>{const params=new URLSearchParams();for(const key of taxonomy){const value=scalar(search[key]);if(value)params.set(key,value);}return params;};
const sameScope=(a:URLSearchParams,b:string)=>{const c=new URLSearchParams(b);return [...new Set([...a.keys(),...c.keys()])].every(key=>a.get(key)===c.get(key));};
/** Lead text naming the preset tag scope of /live/current, like the original page title. */
export function liveScopeLead(search:Search):string|undefined{const scope=liveScope(search);return livePresets.find(p=>sameScope(scope,p.scope))?.lead||undefined;}
/** Switching one dimension must not silently clear another. Restart at the
 * first result and only forward the public live search and page size. */
export function liveViewTabs(search:Search) {
 const scope=liveScope(search), hours=scalar(search.hours)||'';
 const href=(filters:URLSearchParams,start:string)=>{
  const params=new URLSearchParams(filters);
  for(const key of ['q','limit']){
   const value=scalar(search[key]);
   if(value)params.set(key,value);
  }
  if(start)params.set('hours',start);
  return '/live/current'+(params.size?'?'+params.toString().replace(/%2C/gi,','):'');
 };
 const channels=livePresets.map(p=>({label:p.label,href:href(new URLSearchParams(p.scope),hours),active:sameScope(scope,p.scope)}));
 if(!channels.some(item=>item.active))channels.unshift({label:'自訂分類',href:href(scope,hours),active:true});
 const starts=['','24'];
 if(!starts.includes(hours))starts.push(hours);
 const windows=starts.map(start=>({label:start?start+' 小時內':'不限',href:href(scope,start),active:hours===start}));
 return {channels,windows};
}
export function wallVariantTabs():ReportTab[]{return [{href:'/live/walls/news',label:'新聞直播'},{href:'/live/walls/china',label:'中國直播'},{href:'/live/walls/alternate',label:'其他直播'}];}

export function canonicalTabPath(path:string):string{return path.replace(/^\/ai\/days\/\d{4}-\d{2}-\d{2}(?:\/(?!prompt$)[^/]+)?(\/prompt)?$/,(_match,prompt)=>'/ai/days'+(prompt||'')).replace(/^(\/channels\/\d+\/ai\/days)\/\d{4}-\d{2}-\d{2}$/,'$1').replace(/^\/live\/days\/\d{4}-\d{2}-\d{2}$/,'/live/days');}
/** API report switches supply an explicit active flag; false must override
 * path matching when several links share a path but select different queries. */
export function currentTab(href:string,active:string,explicit?:boolean){return explicit??(href===active||(!active.includes('?')&&canonicalTabPath(href.split('?')[0]!)===canonicalTabPath(active)));}
