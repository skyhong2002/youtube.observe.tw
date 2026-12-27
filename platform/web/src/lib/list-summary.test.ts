import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {listConditions} from './list-summary';
import {navigationMatch, NAV_GROUPS, REPORT_NAV_GROUPS, RESEARCH_LINKS} from './site-nav';
import WallPlayer from '../components/WallPlayer';

test('collapsed list controls disclose thresholds, order, scope and exact ranked windows',()=>{
    assert.deepEqual(listConditions({column:'publishedAt',min:'',from:'',to:''}),[]);
    assert.deepEqual(listConditions({column:'viewCount',from:'2026-10-01',to:'2026-10-11',min:'1000',channelId:'3',channelIds:'2,3'}),
        ['依觀看數排序','2026-10-01 至 2026-10-11（台北時間）','觀看至少 1,000','指定頻道 #3','限定頻道 #2、#3']);
    assert.deepEqual(listConditions({since:'2026-10-01T05:01:00.000Z',until:'2026-10-11T05:01:00.000Z'}),['排行精確時間窗']);
    assert.deepEqual(listConditions({}, {column:'view_week',scope:'tag',min:0,minMetric:'subscribers'}),['依近七日觀看增量排序','訂閱人數至少 0']);
});

test('mobile task groups retain every desktop report and its selected query exactly once',()=>{
    const hrefs=(groups:typeof NAV_GROUPS)=>groups.flatMap(group=>group.links.map(link=>link.href)).sort();
    assert.deepEqual(hrefs(REPORT_NAV_GROUPS),hrefs(NAV_GROUPS));
    assert.deepEqual(REPORT_NAV_GROUPS.map(g=>g.links.map(l=>l.short)),[
        ['AI 議題','人物','選戰'],['影片','直播','關鍵字'],['頻道','分類','群組'],
    ]);
});

test('each nested report and tool selects only its own navigation link',()=>{
    const links=[...NAV_GROUPS.flatMap(group=>group.links), ...RESEARCH_LINKS];
    for(const path of ['/live/days','/ai/events/1','/boards/view','/compare/titles','/vocabulary','/channels/4'])
        assert.equal(links.filter(link=>navigationMatch(path,link.href)).length,1,path);
    assert.equal(navigationMatch('/live/current','/live/current?or=1,2'),'page');
    assert.equal(navigationMatch('/videoscope','/videos'),undefined);
});

test('wall slots provide a named external fallback before loading any third-party frame',()=>{
    const html=renderToStaticMarkup(createElement(WallPlayer,{id:'FixtureLive',label:'合成直播',opened:false,onChange:()=>{}}));
    assert.doesNotMatch(html,/<iframe/);
    assert.match(html,/watch\?v=FixtureLive/);
    assert.match(html,/載入播放器/);
});

import {MayorShare} from '../components/MayorShare';
test('a missing chart is explained without hiding real zero observations',()=>{
    const render=(value:number|null,view:'share'|'raw')=>renderToStaticMarkup(createElement(MayorShare,{
        view,city:'taipei',part:'chart',search:{},
        series:[{name:'甲',unit:'觀看引用',points:[{time:'2026-10-11',value}]}],
    }));
    assert.match(render(null,'raw'),/沒有可繪製的觀測值/);
    assert.match(render(null,'share'),/無法計算占比/);
    assert.match(render(0,'raw'),/role="img"/);
});

import {invalidQueryRecovery} from './invalid-query-recovery';
import {Pagination} from '../components/Pagination';
test('list summaries respect route precedence and supported parameters only',()=>{
    assert.deepEqual(listConditions({channelIds:'1,3'}, {column:'view_week',scope:'directory',min:null,minMetric:'views'},'/channels'),['依近七日觀看增量排序']);
    assert.deepEqual(listConditions({channelId:'1',days:'6'},undefined,'/channels/103/videos'),['指定頻道 #103']);
    assert.deepEqual(listConditions({days:'6'},undefined,'/keywords/交通/videos'),['往前 6 天']);
    assert.deepEqual(listConditions({days:'6'}),[]);
});
test('query recovery drops only invalid sort and pagination, never links off site',()=>{
    assert.equal(invalidQueryRecovery('/channels',{column:'no',q:'hi',offset:'99'})?.href,'/channels?q=hi');
    assert.equal(invalidQueryRecovery('//example.invalid',{}),null);
    const html=renderToStaticMarkup(createElement(Pagination,{collection:{rows:[],limit:50,total:4,offset:100},search:{offset:'100',q:'hi'},path:'/videos'}));
    assert.match(html,/已超出最後一頁/);
    assert.match(html,/href="\/videos\?q=hi"/);
    assert.doesNotMatch(html,/offset=50/);
});

import {appliedPeriod,periodModel} from './live-period-fields';
import {LivePeriodFields} from '../components/LivePeriodFields';
import {privateRoute} from './private-proxy';
test('live periods submit only the selected time basis and distinguish inclusive windows',()=>{
    function period(path:string,values:Record<string,string>){
        const model=periodModel(path,Object.entries(values).map(([key,value])=>({key,value,type:'text',label:key})),{});
        assert.ok(model);
        return {html:renderToStaticMarkup(createElement(LivePeriodFields,{model})),description:model.description};
    }
    const daily=period('/live/days',{date:'2026-10-11',from:'',to:''});
    assert.match(daily.html,/name="date"/);assert.doesNotMatch(daily.html,/name="(from|to|days)"/);
    const continuous=period('/live/continuous',{date:'2026-10-11',days:'5',from:'',to:''});
    assert.match(continuous.html,/name="to" value="2026-10-11"/);assert.doesNotMatch(continuous.html,/name="(date|today)"/);
    assert.match(continuous.description,/共 5 日/);
    assert.match(period('/live/hours',{days:'5',from:'',to:''}).description,/共 6 日/);
    assert.match(period('/live/trends/daily',{from:'year',to:'2026-10-11'}).html,/name="from" value="year"/);
});
test('local bridge allows refresh only for one valid video and supported methods',()=>{
    for(const method of ['GET','POST','DELETE'])assert.equal(privateRoute('/auth/admin/video-refresh/FixtureAa01',method),true);
    for(const id of ['bad','FixtureAa01/','FixtureAa0%'])assert.equal(privateRoute('/auth/admin/video-refresh/'+id,'GET'),false);
    assert.equal(privateRoute('/auth/admin/video-refresh/FixtureAa01','PUT'),false);
});

test('unlabelled wall slots can be checked against local records before playback',()=>{
    const html=renderToStaticMarkup(createElement(WallPlayer,{id:'FixtureLive',label:'直播 1',opened:false,onChange:()=>{}}));
    assert.match(html,/核對本站來源.*直播 1/);
    assert.doesNotMatch(html,/<iframe/);
});
test('an applied live period gives the dates read, their own count and only the reason still missing',()=>{
    const applied=(path:string,values:Record<string,string>,from:string,to:string)=>
        appliedPeriod(periodModel(path,Object.entries(values).map(([key,value])=>({key,label:key,type:'text',value})) as never,{})!,{from,to});
    const blank={from:'',to:''};
    assert.equal(applied('/live/trends/daily',{...blank,days:'7'},'2026-10-04','2026-10-11'),'2026-10-04 至 2026-10-11（共 8 日） · 迄日為最近來源日');
    assert.equal(applied('/live/trends/daily',{...blank,from:'2026-10-01'},'2026-10-01','2026-10-11'),'2026-10-01 至 2026-10-11（共 11 日） · 迄日為最近來源日');
    assert.equal(applied('/live/trends/daily',{from:'2026-10-01',to:'2026-10-03'},'2026-10-01','2026-10-03'),'2026-10-01 至 2026-10-03（共 3 日）');
    // The start is cut off at the first day the source has: the count follows the dates, not the request.
    assert.equal(applied('/live/channels',{from:'',to:'2022-11-20',days:'7'},'2022-11-19','2022-11-20'),'2022-11-19 至 2022-11-20（共 2 日） · 起日由迄日往前推算');
    assert.equal(applied('/live/continuous',{...blank,days:'7',today:'1'},'2026-10-04','2026-10-10'),'2026-10-04 至 2026-10-10（共 7 日） · 迄日為最近來源日往前 1 日');
    // Hours ignore the shift once a start is given; with only an end they apply it. Continuous reports do the reverse.
    assert.equal(applied('/live/hours',{...blank,from:'2026-10-05',today:'2'},'2026-10-05','2026-10-11'),'2026-10-05 至 2026-10-11（共 7 日） · 迄日為最近來源日');
    assert.equal(applied('/live/hours',{from:'',to:'2026-10-11',today:'2'},'2026-10-02','2026-10-09'),'2026-10-02 至 2026-10-09（共 8 日） · 迄日為 2026-10-11 往前 2 日');
    assert.equal(applied('/live/continuous',{from:'',to:'2026-10-11',today:'2'},'2026-10-05','2026-10-11'),'2026-10-05 至 2026-10-11（共 7 日） · 起日由迄日往前推算');
    assert.equal(applied('/live/periods',{...blank,date:'2026-10-11'},'2026-10-11','2026-10-11'),'2026-10-11');
    // Without the dates read, the submitted wording stays.
    assert.match(applied('/live/channels',{...blank,days:'7'},'',''),/最近來源日 結束 · 共 8 日/);
});
