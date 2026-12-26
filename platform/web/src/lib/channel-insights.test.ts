import {test} from "node:test";
import {strict as assert} from "node:assert";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import type {ChannelInsights} from "../../../shared/people";
import {ChannelInsightsBoard} from "../components/people/ChannelInsightsBoard";
import type {Search} from "./api";
import {channelInsightsFixture as fixture, channelInsightsMeta as meta} from "./fixtures/channel-insights";
import {renderSettled} from './render-settled';

function render(patch: Partial<ChannelInsights> = {}, search: Search = {}) {
    return renderToStaticMarkup(createElement(ChannelInsightsBoard,{data:{...fixture,...patch},meta,search}));
}
function settledRender(patch: Partial<ChannelInsights> = {}, search: Search = {}) {
    return renderSettled(createElement(ChannelInsightsBoard,{data:{...fixture,...patch},meta,search}));
}
function links(html: string) {
    return [...html.matchAll(/href="([^"]*)"/g)].map(match =>
        new URL(match[1]!.replaceAll("&amp;", "&"), "https://example.com/"));
}

test("channel report cites exact channel events and keeps people, comparison and daily links in range", () => {
    const revision = "a".repeat(64);
    const url = `/media/channels/39/${revision}.png`;
    const html = render({channelAvatar:{url,revision,width:192,height:192,cachedAt:"2026-12-13T00:00:00.000Z"}});
    assert.ok(html.match(/<h1\b.*?<\/h1>/)?.[0].includes(`src="${url}"`));
    assert.match(html,/示範新聞 LIVE 報導分析/);
    assert.match(html,/有 1 天缺少分析/);
    assert.match(html,/無法核對 2 筆影片引用/);
    assert.match(html,/虛線表示缺少分析/);
    assert.match(html,/62\.0%/);
    assert.match(html,/標題摘錄「林文平公布第一期開放日期」/);
    const hrefs = links(html).map(url => url.pathname + url.search + url.hash);
    assert.ok(hrefs.includes(fixture.timeline[0]!.href));
    assert.ok(hrefs.includes("/channels/39/ai/days?date=2026-12-13"));
    assert.ok(hrefs.includes("/channels/39/ai?history=1"));
    assert.ok(hrefs.includes("/ai/aspects?date=2026-12-13&days=7"));
    assert.ok(hrefs.includes("/people/"+encodeURIComponent("林文平")+"?date=2026-12-13&days=7&channelId=39#timeline"));
});

test("timeline filters compose, reset offset and keep distribution denominators fixed", () => {
    const html = render({total:0,timeline:[]},{offset:"40",camp:"泛綠",category:"地方"});
    assert.match(html,/沒有事件符合目前的篩選/);
    assert.match(html,/id="channel-events"/);
    assert.match(html,/62\.0%/);
    assert.doesNotMatch(html,/offset=40/);
    const targets = links(html).filter(link => link.pathname === "/channels/39/insights" && link.hash === "#channel-events");
    assert.ok(targets.some(({searchParams: p}) => p.get("camp") === "泛綠" && p.get("angle") === "台灣" && p.get("category") === "地方"));
    assert.ok(targets.some(({searchParams: p}) => !p.has("camp") && p.get("category") === "地方"));
    assert.ok(targets.some(({searchParams: p}) => p.size === 2 && p.get("date") === fixture.coverage.to && p.get("days") === "7"));
    const paged = links(render({offset:20},{offset:"20",angle:"其他描述"}));
    const pages = paged.filter(link => link.searchParams.has("offset") && link.hash === "#channel-events");
    assert.deepEqual(pages.map(link => link.searchParams.get("offset")), ["0","40"]);
    assert.ok(pages.every(link => link.searchParams.get("angle") === "其他描述"));
});

test("period tone uses distinct evidence, not the daily sum; missing assessments stay unknown", () => {
    const empty = {正面:0,負面:0,中立:0,混合:0,無法判斷:0};
    const one = render({tones:{...empty,混合:1}});
    assert.match(one,/1 筆人物與影片配對/);
    assert.match(one,/100\.0%/);
    const noTone = render({tones:empty,ranking:[],timeline:fixture.timeline.map(event => ({...event,evidence:[]})),
        trend:fixture.trend.map(day => ({...day,tones:day.tones ? empty : null}))});
    assert.match(noTone,/目前沒有可核對的標題語氣分析/);
    assert.match(noTone,/沒有列出可辨識的人名/);
    assert.match(noTone,/市府公布河岸公園改造計畫/);
    assert.doesNotMatch(noTone,/中立 0|0 筆人物與影片配對|NaN|Infinity/);
});

test("empty dates, one-day views and filtered labels have safe, recoverable rendering", async () => {
    const missing = await settledRender({coverage:{...fixture.coverage, observedDays:0},events:0,videos:0});
    assert.match(missing,/這段期間尚無每日分析/);
    assert.match(missing,/歷史模型評分/);
    assert.doesNotMatch(missing,/NaN|Infinity|人物報導語氣/);
    assert.match(await settledRender({events:0}),/這段期間沒有列出事件/);
    const single = await settledRender({coverage:{...fixture.coverage,from:fixture.coverage.to,days:1,observedDays:1}},{category:"<script>"});
    assert.match(single,/查看 2026-12-13 每日分析/);
    assert.match(single,/&lt;script&gt;/);
    assert.doesNotMatch(single,/逐日趨勢|<script>/);
});

test("unknown distributions remain visible and trends label observations without filling gaps", () => {
    const trend = fixture.trend.map((point,i) => ({...point,events:i===4?0:i===5?1:null}));
    const html = render({events:4,trend,camps:[{label:"無法判斷",events:3,videos:3},{label:"泛綠",events:1,videos:1}]});
    assert.match(html,/bg-zinc-600 dark:bg-zinc-300" style="width:75%"/);
    assert.doesNotMatch(html,/不列占比/);
    assert.match(html,/選取日.*其他日期.*虛線表示缺少分析/);
    assert.deepEqual([...html.matchAll(/bottom-full[^>]+>(\d+)<\/span>/g)].map(m=>m[1]), ["0","1"]);
    assert.match(html,/aria-valuetext="2026-12-12 1 則"/);
    assert.match(html,/href="\/channels\/39\/ai\/days\?date=2026-12-12"/);
});

test("empty channel recovery keeps the selected channel and event filters", () => {
    const html = render({events:0},{camp:"中立",angle:"台灣",category:"地方",offset:"40"});
    const wider = links(html).find(u=>u.searchParams.get("days")==="90" && u.searchParams.has("date"));
    assert.equal(wider?.pathname,"/channels/39/insights");
    assert.deepEqual(Object.fromEntries(wider!.searchParams),{camp:"中立",angle:"台灣",category:"地方",days:"90",date:fixture.coverage.to});
    assert.match(html,/href="\/channels\/39\/ai\/days">查閱頻道每日分析/);
});

test("a dimension without any classified event states missing evidence instead of a 100% bar and stays filterable", () => {
    const unknown = [{label:"無法判斷",events:2,videos:2}];
    const distribution = (html: string) => html.slice(html.indexOf('id="channel-distribution"'),html.indexOf('id="channel-people"'));
    const all = distribution(render({events:2,videos:2,camps:unknown,angles:unknown,categories:unknown},{camp:"無法判斷"}));
    assert.equal(all.match(/這 2 則事件的摘要沒有標示，或依據不足，因此不列占比/g)?.length,1);
    assert.doesNotMatch(all,/%"|100\.0%|依事件數計算占比|政治立場/);
    assert.equal(all.match(/2 則 · 2 支/g)?.length,3);
    const targets = links(all).filter(link => link.hash === "#channel-events" && link.search);
    assert.equal(targets.length,3);
    assert.ok(targets.some(({searchParams:p}) => !p.has("camp")));
    assert.ok(targets.some(({searchParams:p}) => p.get("camp") === "無法判斷" && p.get("angle") === "無法判斷"));
    assert.ok(targets.every(({searchParams:p}) => p.get("days") === "7" && p.get("date") === fixture.coverage.to));
    const partial = distribution(render({events:2,camps:unknown,angles:[{label:"台灣",events:2,videos:2}],categories:unknown}));
    assert.match(partial,/依事件數計算占比.*政黨角度、新聞分類：這 2 則事件/s);
    assert.equal(partial.match(/100\.0%/g)?.length,1);
    assert.match(partial,/政治立場/);
});
