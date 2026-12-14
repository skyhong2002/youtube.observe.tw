import {strict as assert} from "node:assert";
import {test} from "node:test";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import type {Search} from "./api";
import type {PersonReport, PeopleReport} from "../../../shared/people";
import {PeopleView} from "../components/people/PeopleView";
import {PeopleEventCard} from "../components/people/PeopleEventCard";
import {peopleReport, personReport, peopleMeta} from "./people-fixture";
const render = (data: PersonReport | PeopleReport, search: Search = {}) =>
    renderToStaticMarkup(createElement(PeopleView,{data,meta:peopleMeta,search}));

test("ranking carries the selected dates into encoded profile URLs, displays missing dates and keeps zero distinct", () => {
    const html = render(peopleReport,{days:"7", date:"2026-12-13", q:"林", offset:"40"});
    assert.ok(html.includes('/people/'+encodeURIComponent(personReport.name)+'?days=7&amp;date=2026-12-13'));
    assert.match(html,/12\/08 0 則、12\/09 缺少資料/);
    assert.match(html,/已分析 6 \/ 7 天/);
    assert.match(html,/已分析 3 則標題/);
    assert.match(html,/暫無語氣分析/);
    assert.match(html,/href="\/people\?q=%E6%9E%97&amp;date=2026-12-13&amp;days=28"/);
    assert.doesNotMatch(html,/offset=40/);
    assert.match(html,/資料來源與計算方式/);
});
test("profile shows title-level evidence and provenance with exact event links", () => {
    const html = render(personReport);
    assert.match(html,/已分析 3 支/);
    assert.match(html,/33\.3%/);
    assert.match(html,/title-tone-v1/);
    assert.match(html,/標題肯定/);
    assert.match(html,/href="\/channels\/1\/ai\/days\?pk=701&amp;event=[^"]+&amp;item=0"/);
    assert.match(html,/href="https:\/\/www.youtube.com\/watch\?v=fixture0001"/);
    assert.match(html,/href="\/videos\/fixture0001"/);
    assert.match(html,/aria-label="頻道事件，選擇日期"/);
    assert.ok(html.includes('/people/'+encodeURIComponent("王立新")));
    assert.match(html,/這是開發驗證資料/);
});
test("timeline filters keep the other dimension, clear paging, and never shrink overall summary counts", () => {
    const html = render({...personReport,total:0,timeline:[],offset:0},{tone:"負面",channelId:"2",offset:"15",limit:"3"});
    assert.match(html,/找不到符合條件的事件/);
    assert.match(html,/頻道事件<\/dt><dd[^>]+>9</);
    assert.match(html,/清除篩選/);
    assert.match(html,/channelId=2&amp;tone=%E6%AD%A3%E9%9D%A2#timeline/);
    assert.match(html,/channelId=3&amp;tone=%E8%B2%A0%E9%9D%A2#timeline/);
    assert.doesNotMatch(html,/offset=15/);
});
test("missing person and empty ranking offer recovery without invented values", () => {
    assert.match(render({...personReport,events:0,timeline:[],total:0}),/這段期間尚無相關事件/);
    assert.match(render({...peopleReport,ranking:[],total:0},{q:"小影"}),/找不到符合的人物/);
});
test("unresolved or unsafe event and video references cannot produce links or attributed quotes", () => {
    const event = {...personReport.timeline[0]!,href:"javascript:alert(1)",videos:[{videoId:"../admin",title:"來源"}]};
    const html = renderToStaticMarkup(createElement(PeopleEventCard,{event}));
    assert.doesNotMatch(html,/javascript:|\.\.\/admin|標題摘錄/);
    assert.match(html,/尚無可核對的引用影片/);
});

test("a historical page without title evidence retains events, without displaying false neutrality or empty filters", () => {
    const empty = peopleReport.ranking[1]!.tones;
    const rank = render({...peopleReport, ranking: peopleReport.ranking.map(row => ({...row, tones:empty}))});
    assert.match(rank,/本頁人物尚無可核對的標題語氣分析/);
    assert.doesNotMatch(rank,/暫無語氣分析|報導語氣 · 已分析影片/);
    const page = render({...personReport, tones:empty,
        media:personReport.media.map(row => ({...row,tones:empty})),
        trend:personReport.trend.map(point => ({...point,tones:point.events == null ? null : empty})),
        timeline:personReport.timeline.map(event => ({...event,evidence:[]}))});
    assert.match(page,/尚無可核對的人物語氣分析/);
    assert.match(page,/溪畔步道整修完成/);
    assert.doesNotMatch(page,/依報導語氣篩選時間線|中立 0|NaN|Infinity/);
});
test("trend drilldown selects one day and paginated timeline follows the same observed dates", () => {
    const html = render(personReport);
    assert.match(html, /date=2026-12-13&amp;days=1#timeline/);
    assert.match(html, /days=7&amp;date=2026-12-13&amp;offset=3#timeline/);
    const justToday = render({...personReport, trend:personReport.trend.slice(-1),
        coverage:{...personReport.coverage, days:1,observedDays:1,from:personReport.coverage.to}});
    assert.match(justToday,/查看 2026-12-13 的相關事件/);
    assert.doesNotMatch(justToday,/type="range"/);
});

test("sorting starts on page one and keeps the range, query and page size across search and paging", () => {
    const html = render({...peopleReport,total:200,offset:40},{days:"7",date:"2026-12-13",q:"林",offset:"40",limit:"20",sort:"videos",order:"desc"});
    const urls = [...html.matchAll(/href="(\/people\?[^"]+)#ranking"/g)].map(m =>
        new URL(m[1]!.replaceAll("&amp;", "&"), "https://example.org").searchParams);
    const sort = urls.filter(p=>!p.has("offset"));
    assert.deepEqual(sort.map(p=>p.get("sort")), ["name","latest","events","videos","channels","analysed"]);
    assert.ok(sort.every(p=>p.get("days")==="7" && p.get("date")==="2026-12-13" && p.get("limit")==="20" && p.get("q")==="林"));
    assert.equal(sort.find(p=>p.get("sort")==="videos")?.get("order"),"asc");
    assert.equal(sort.find(p=>p.get("sort")==="name")?.get("order"),"asc");
    assert.ok(urls.some(p=>p.get("offset")==="60" && p.get("sort")==="videos" && p.get("order")==="desc"));
    assert.match(html,/type="hidden" name="sort" value="videos"/);
});
