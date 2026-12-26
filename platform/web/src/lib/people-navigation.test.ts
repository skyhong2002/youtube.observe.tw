import {test} from "node:test";
import {strict as assert} from "node:assert";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {ChannelComparisonView} from "../components/people/ChannelComparisonView";
import {channelInsightsFixture as channel,channelInsightsMeta as meta} from "./fixtures/channel-insights";
import {withObservationLinks} from "./observation-links";
import {resolveRoute} from "./routes";
import {publicApiUrl} from "./public-data";
import {publicRenderDecision} from "./public-render";
import {reportLinkPrefetch, type ReportData} from "./report-contract";
import {renderSettled} from './render-settled';

test("people routes keep exact spelling and queries through public rendering",()=>{
    const path="people/"+encodeURIComponent("林 %41");
    assert.equal(resolveRoute(["people","林 %41"])?.apiPath,path);
    assert.equal(resolveRoute(["people","甲","b"]),null);
    assert.equal(resolveRoute(["channels","39","insights"])?.kind,"channel-insights");
    assert.equal(publicApiUrl("https://example.com/api/v1",path,{days:"28"}),"https://example.com/api/v1/"+path+"?days=28");
    assert.deepEqual(publicRenderDecision(new URL("https://example.com/"+path+"?days=28")),{kind:"render",target:"filtered",eligible:null});
    assert.equal(reportLinkPrefetch("/"+path),false);
});

test("channel daily citations and people cells preserve source version and date without mutating API rows",()=>{
    const href="/channels/39/ai/days?pk=31&event=first&item=0";
    const report:ReportData={title:"",rows:[{title:"first",eventHref:href},{title:"second",eventHref:"/channels/40/ai/days?pk=23"}],columns:[],offset:0,total:2,limit:20};
    const daily=withObservationLinks(report,"/channels/39/ai/days/2026-12-13");
    assert.deepEqual(daily.rows[0]!.title,{value:"first",href});
    assert.equal(daily.rows[1]!.title,"second");
    assert.equal(report.rows[0]!.title,"first");
    assert.equal(reportLinkPrefetch(href),false);
    const people=withObservationLinks({...report,rows:[{name:"王甲"},{name:"未知"}],words:[{term:"王甲",weight:2}],
        sections:[{key:"people-matrix",title:"",columns:[],rows:[{date:"2026-12-12"},{date:"2026-12-13"}]}]},"/channels/39/people");
    const expected="/people/"+encodeURIComponent("王甲")+"?date=2026-12-13&days=2&channelId=39";
    assert.deepEqual(people.rows[0]!.name,{value:"王甲",href:expected});
    assert.equal(people.words?.[0]?.href,expected);
    assert.equal(people.rows[1]!.name,"未知");
});

test("comparison labels, coverage, denominator and filtered channel deep links",()=>{
    const data={coverage:channel.coverage,channels:[channel]};
    const render=(by:string)=>renderToStaticMarkup(createElement(ChannelComparisonView,{data,meta,search:{by}}));
    const camp=render("camp");
    assert.match(camp,/無法判斷 31/);
    assert.match(camp,/62\.0%/);
    assert.ok(camp.includes("/channels/39/insights?date=2026-12-13&amp;days=7&amp;camp="+encodeURIComponent("泛藍")+"#channel-events"));
    assert.match(camp,/歷史模型評分/);
    const angle=render("angle");
    assert.ok(angle.includes("angle="+encodeURIComponent("台灣")+"#channel-events"));
    assert.match(angle,/已分析 6 \/ 7 天/);
    assert.doesNotMatch(angle,/NaN|Infinity/);
});

test("empty comparisons retain their dimension across the full 90-day search",async ()=>{
    const data={coverage:{...channel.coverage,observedDays:0},channels:[]};
    const html=await renderSettled(createElement(ChannelComparisonView,{data,meta,search:{by:"angle"}}));
    assert.match(html,/href="\/ai\/aspects\?by=angle&amp;date=2026-12-13&amp;days=90"/);
    assert.match(html,/href="\/ai\/days">查閱每日議題/);
    assert.doesNotMatch(html,/長條顯示/);
});

test("a fully unclassified dimension retains its source link without a percentage bar",()=>{
    const only=[{label:"無法判斷",events:channel.events,videos:channel.videos}];
    for(const by of ["angle","camp"]){
        const data={coverage:channel.coverage,channels:[{...channel,camps:only,angles:only}]};
        const html=renderToStaticMarkup(createElement(ChannelComparisonView,{data,meta,search:{by}}));
        assert.match(html,/則事件均無足夠依據/);
        assert.doesNotMatch(html,/100\.0%|style="flex:/);
        assert.ok(html.includes(by+"="+encodeURIComponent("無法判斷")+"#channel-events"));
    }
});
