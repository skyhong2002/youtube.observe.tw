import {strict as assert} from "node:assert";
import {after, test} from "node:test";
import {registerHooks} from "node:module";
import {createElement} from "react";
import {renderToReadableStream, renderToStaticMarkup} from "react-dom/server";
import {RecoveryHint} from "../components/people/ObservationEmpty";
import {findRecovery, type ReadApi, type Recovery, type RecoverySource} from "../components/people/observation-recovery";
import {ChannelComparisonView} from "../components/people/ChannelComparisonView";
import {ChannelInsightsBoard} from "../components/people/ChannelInsightsBoard";
import {PeopleView} from "../components/people/PeopleView";
import type {Search} from "./api";
import {channelInsightsFixture as insights, channelInsightsMeta as meta} from "./fixtures/channel-insights";
import {peopleReport, personReport} from "./people-fixture";
import {renderSettled} from './render-settled';

// Empty views load the server-only client on demand. No test here may reach a real API.
const hook = registerHooks({resolve: (specifier, context, next) => next(specifier,
    specifier === "server-only" ? {...context, conditions: [...context.conditions, "react-server"]} : context)});
after(() => hook.deregister());
globalThis.fetch = async () => new Response(null, {status: 503});

const coverage = {...peopleReport.coverage, from: "2026-12-16", to: "2026-12-22", observedDays: 0, channels: 0, sources: 0};
const observed = {...coverage, from: "2026-10-11", to: "2026-10-11", days: 1, observedDays: 1, channels: 3};
const person: RecoverySource = {kind: "person", name: "林 甲"};

/** Replies per API path and records every request, so extra probing fails a test. */
function api(replies: Record<string, unknown>) {
    const calls: [string, Search][] = [];
    const read = (async (path: string, search: Search = {}, options?: {optional?: boolean}) => {
        assert.equal(options?.optional, true);
        calls.push([path, JSON.parse(JSON.stringify(search))]);
        return Object.hasOwn(replies, path) ? {ok: true, response: {data: replies[path], meta}} : {ok: false, status: 503, code: "X"};
    }) as ReadApi;
    return {read, calls};
}
const daily = {date: "2026-10-11", source: "daily-cache"};
const hint = (found: Recovery | null | undefined, source: RecoverySource, path: string, search: Search = {}, days = 7) =>
    renderToStaticMarkup(createElement(RecoveryHint, {found, source, path, search, coverage: {...coverage, days}}));
const hrefs = (html: string) => [...html.matchAll(/href="([^"]*)"/g)].map(m => decodeURIComponent(m[1]!.replaceAll("&amp;", "&")));

// First: later synchronous renders leave their own lookups behind.
test("the empty page waits for the confirmed period instead of streaming a pending text", async t => {
    const urls: string[] = [];
    t.mock.method(globalThis, "fetch", async (url: string) => {
        urls.push(new URL(url).pathname+new URL(url).search);
        return Response.json({meta, data: url.includes("/ai/days") ? daily : {...peopleReport, coverage: observed}});
    });
    const stream = await renderToReadableStream(createElement(PeopleView, {meta, search: {}, data: {...peopleReport, coverage, ranking: [], total: 0}}));
    await stream.allReady;
    const html = await new Response(stream).text();
    assert.ok(hrefs(html).includes("/people?date=2026-10-11&days=7"));
    assert.match(html, /3 個頻道 · 5 位人物/);
    // A streamed boundary would hold one of the gateway's HTML buffers while the read runs.
    assert.doesNotMatch(html, /正在核對|\$RC\(/);
    assert.deepEqual(urls, ["/api/v1/ai/days", "/api/v1/people?date=2026-10-11&days=1&limit=1"]);
});

test("a cross-channel date is confirmed by one single-day read that keeps the research filters", async () => {
    const people = api({"ai/days": daily, people: {...peopleReport, coverage: observed, total: 2}});
    assert.deepEqual(await findRecovery(people.read, {kind: "people"}, {q: "林", days: "7", offset: "40", limit: "20"}, coverage),
        {status: "confirmed", date: "2026-10-11", channels: 3, events: null, matches: 2});
    assert.deepEqual(people.calls, [["ai/days", {}], ["people", {date: "2026-10-11", days: "1", limit: "1", q: "林"}]]);

    const name = "people/"+encodeURIComponent("林 甲");
    const one = api({"ai/days": daily, [name]: {...personReport, coverage: observed, total: 0}});
    assert.equal((await findRecovery(one.read, person, {channelId: "39", tone: "正面"}, coverage) as {matches: number}).matches, 0);
    assert.deepEqual(one.calls[1], [name, {date: "2026-10-11", days: "1", limit: "1", channelId: "39", tone: "正面"}]);

    const comparison = api({"ai/days": daily, "ai/channel-comparison": {coverage: observed, channels: [insights, insights]}});
    assert.deepEqual(await findRecovery(comparison.read, {kind: "comparison"}, {by: "angle"}, coverage),
        {status: "confirmed", date: "2026-10-11", channels: 2, events: 100, matches: null});
});

test("a daily date that the report cannot confirm stays a reference", async () => {
    const reference = {status: "reference", date: "2026-10-11"};
    for (const replies of [{"ai/days": daily}, {"ai/days": daily, people: {...peopleReport, coverage: {...observed, observedDays: 0}}}])
        assert.deepEqual(await findRecovery(api(replies).read, {kind: "people"}, {}, coverage), reference);
    // The report already said this window is empty, so no second read is worth making.
    const inside = api({"ai/days": {...daily, date: "2026-12-20"}, people: peopleReport});
    assert.deepEqual(await findRecovery(inside.read, {kind: "people"}, {}, coverage), {status: "reference", date: "2026-12-20"});
    assert.equal(inside.calls.length, 1);
});

test("a channel needs a full-day source with events; the running-day version is not enough", async () => {
    const report = (type: string, total: number, to: string | null = "2026-10-11") =>
        ({"channels/39/ai/days": {total, rows: [], period: {from: to, to}, sections: [{key: "sources", rows: [{type}]}]}});
    const find = (replies: Record<string, unknown>) => findRecovery(api(replies).read, {kind: "channel", channelId: 39}, {}, coverage);
    assert.deepEqual(await find(report("oneday", 24)), {status: "confirmed", date: "2026-10-11", events: 24, channels: null, matches: null});
    assert.equal((await find(report("todate", 24)))?.status, "reference");
    assert.equal((await find(report("oneday", 0)))?.status, "reference");
    assert.equal((await find(report("oneday", 24, "2026-12-20")))?.status, "reference");
    assert.equal(await find(report("oneday", 0, null)), null);
});

test("missing, malformed, failed and slow sources never produce a date", async () => {
    const find = (read: ReadApi, budget?: number) => findRecovery(read, {kind: "people"}, {}, coverage, budget);
    for (const reply of [{}, {"ai/days": {date: null, source: "none"}}, {"ai/days": {...daily, date: "2026-02-31"}}, {"ai/days": {...daily, date: "x"}}])
        assert.equal(await find(api(reply).read), null);
    assert.equal(await find(async () => {throw new Error("offline");}), null);
    assert.equal(await find(() => new Promise(() => {}), 5), null);
});

test("the switch ends on the confirmed date, keeps length and filters, and states its limits", () => {
    const search = {q: "林", sort: "latest", offset: "40", days: "7"};
    const html = hint({status: "confirmed", date: "2026-10-11", channels: 3, events: null, matches: 2}, {kind: "people"}, "/people", search);
    assert.ok(hrefs(html).includes("/people?q=林&sort=latest&days=7&date=2026-10-11"));
    assert.ok(hrefs(html).includes("/ai/days/2026-10-11"));
    assert.match(html, /切換到 2026-10-05 至 2026-10-11/);
    assert.match(html, /3 個頻道 · 2 位符合的人物/);
    assert.match(html, /早 66 天/);
    assert.match(html, /保留姓名 林/);
    assert.match(html, /可能另有更近的資料/);
    assert.doesNotMatch(html, /offset|最新/);

    const none = hint({status: "confirmed", date: "2026-12-24", channels: 3, events: null, matches: 0}, person, "/people/x", {channelId: "39"}, 1);
    assert.match(none, /晚 2 天/);
    assert.match(none, /當日沒有符合條件的事件/);
    assert.match(none, /切換到 2026-12-24</);
    assert.ok(hrefs(none).includes("/people?date=2026-12-24&days=1"));
});

test("unconfirmed states link to evidence without offering a switch", () => {
    const channel: RecoverySource = {kind: "channel", channelId: 39};
    const reference = hint({status: "reference", date: "2026-10-11"}, channel, "/channels/39/insights");
    assert.deepEqual(hrefs(reference), ["/channels/39/ai/days?date=2026-10-11"]);
    assert.match(reference, /無法確認這份報表當日也有分析。每日分析也收錄當日累計的版本/);
    assert.deepEqual(hrefs(hint(null, channel, "/channels/39/insights")), ["/channels/39/ai/days"]);
    assert.match(hint(null, channel, "/x"), /目前無法確認/);
    assert.doesNotMatch(reference+hint(undefined, channel, "/x"), /切換到/);
});

test("empty reports lead with recovery and drop zero counts, unusable controls and repeated gaps", async () => {
    const people = await renderSettled(createElement(PeopleView, {meta, search: {}, data: {...peopleReport, coverage, ranking: [], total: 0}}));
    assert.ok(people.indexOf("7 天都沒有可用的分析") < people.indexOf('role="search"'));
    assert.doesNotMatch(people, /0 人|0 個頻道|缺少 7 天|熱門人物/);
    const comparison = await renderSettled(createElement(ChannelComparisonView, {meta, search: {by: "angle"}, data: {coverage, channels: []}}));
    assert.doesNotMatch(comparison, /0 個頻道|比較面向"|各頻道事件占比/);
    assert.match(comparison, /不分期間，不能與逐則事件的占比直接比較/);
    const channel = await renderSettled(createElement(ChannelInsightsBoard, {meta, search: {}, data: {...insights, coverage, events: 0}}));
    assert.doesNotMatch(channel, /天缺少分析/);
    assert.equal(channel.match(/歷史模型評分/g)?.length, 1);
    // Analyses without a match are an answer. They must not trigger a date lookup.
    const unmatched = await renderSettled(createElement(PeopleView, {meta, search: {q: "無"}, data: {...peopleReport, ranking: [], total: 0}}));
    assert.match(unmatched, /6 \/ 7 天有分析，但沒有符合的結果/);
    assert.doesNotMatch(unmatched, /正在核對/);
});

test('bare empty report can show a verified dated week and an explicit way back',async()=>{
    const {defaultWindow}=await import('../components/people/default-window');
    const empty={data:{...peopleReport,ranking:[],total:0,coverage},meta};
    const aligned={...peopleReport,coverage:{...peopleReport.coverage,from:"2026-10-05",to:daily.date}};
    const fixture=api({"ai/days":daily,people:aligned});
    const result=await defaultWindow(fixture.read,'people',{},empty);
    assert.deepEqual(fixture.calls,[["ai/days",{}],["people",{date:daily.date,days:'7'}]]);
    assert.equal(result.data,aligned);
    assert.deepEqual(result.window.original,coverage);
    const html=renderToStaticMarkup(createElement(PeopleView,result));
    assert.match(html,/比預設迄日早 72 天/);
    assert.match(html,/查看原期間<span[^>]*> 2026-12-16 至 2026-12-22/);
    assert.ok(hrefs(html).includes('/people?date=2026-12-22&days=7'));
    assert.ok(hrefs(html).some(link=>link.includes('date=2026-10-11')&&link.includes('days=28')));
    for(const search of [{date:coverage.to},{days:'7'},{q:'查詢'},{sort:'events'},{offset:'40'},{limit:'1'}]){
        const view=await defaultWindow(fixture.read,'people',search,empty);
        assert.equal(view.data,empty.data);
        assert.equal(view.window.checked,undefined);
    }
    const withheld={...empty.data,coverage:{...coverage,withheldSources:1}};
    assert.equal((await defaultWindow(fixture.read,'people',{},{data:withheld,meta})).data,withheld);
    assert.equal(fixture.calls.length,2);
});
test('a wrong window, missing results or slow recovery keeps the original evidence',async()=>{
    const {defaultWindow}=await import('../components/people/default-window');
    const empty={data:{...peopleReport,ranking:[],total:0,coverage},meta};
    for(const data of [peopleReport,empty.data,{channels:[{}],coverage:{...coverage,observedDays:1,from:"2026-10-05",to:daily.date}}]){
        const result=await defaultWindow(api({"ai/days":daily,people:data}).read,'people',{},empty);
        assert.equal(result.data,empty.data);
        assert.deepEqual(result.window.checked,{status:"reference",date:daily.date});
    }
    let calls=0;
    const read:ReadApi=async()=>{calls++;await new Promise(resolve=>setTimeout(resolve,20));return {ok:true,response:{data:daily,meta}} as never};
    const result=await defaultWindow(read,'people',{},empty,1);
    assert.equal(result.window.checked,null);
    await new Promise(resolve=>setTimeout(resolve,35));
    assert.equal(calls,1);
});
test('a historical channel preview must refer to the requested channel',async()=>{
    const {defaultWindow}=await import('../components/people/default-window');
    const empty={data:{...insights,events:0,ranking:[],timeline:[],total:0,coverage},meta};
    const source={period:{to:daily.date},total:2,sections:[{key:'sources',rows:[{type:'oneday'}]}]};
    const aligned={...insights,coverage:{...insights.coverage,days:7,from:"2026-10-05",to:daily.date}};
    for(const channelId of [39,40]){
        const fixture=api({'channels/39/ai/days':source,'channels/39/insights':{...aligned,channelId}});
        const result=await defaultWindow(fixture.read,'channels/39/insights',{},empty);
        assert.equal(result.data.channelId,39);
        assert.equal(result.data.coverage.to,channelId===39?daily.date:coverage.to);
    }
});

test('a bare person profile can use only its own verified week, never a different name or a filtered request',async()=>{
    const {defaultWindow}=await import('../components/people/default-window');
    const empty={data:{...personReport,events:0,total:0,media:[],timeline:[],coverage},meta};
    const aligned={...personReport,offset:0,coverage:{...personReport.coverage,from:"2026-10-05",to:daily.date}};
    const path='people/'+encodeURIComponent(personReport.name);
    for(const data of [aligned,{...aligned,name:"其他人"},{...aligned,timeline:[]},{...aligned,offset:5}]){
        const fixture=api({"ai/days":daily,[path]:data});
        const result=await defaultWindow(fixture.read,path,{},empty);
        assert.equal(result.data,data===aligned?data:empty.data);
        assert.equal((await defaultWindow(fixture.read,path,{tone:"正面"},empty)).data,empty.data);
        assert.equal(fixture.calls.length,2);
    }
});
