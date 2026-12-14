import test from "node:test";
import {strict as assert} from "node:assert";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {channelEventHref} from "../../../shared/channel-event-link";
import {channelDailyList, ChannelDailyList} from "../components/ai/ChannelDailyList";
import {withObservationLinks} from "./observation-links";
import type {ReportData} from "./report-contract";

const path = "/channels/39/ai/days";
const title = "第一期開放 & 第二期動工「河岸公園計畫」";
const href = channelEventHref({channelId:39,pk:31,event:title,item:2});
const row = {date:"2026-12-13",title,eventHref:href,description:"林文平談園區規劃和未來展望",category:"地方",
    camp:"無法判斷",angle:"公共建設",places:"台北",keywords:"工期、步道",people:"林文平、未知",videos:2,
    source:{value:"#31",href:path+"?pk=31"}};
const report: ReportData = {title:"每日分析",rows:[row],total:49,offset:10,limit:10,columns:[],
    metrics:[{label:"已觀測分析日期",value:1,unit:"天"},{label:"來源缺漏引用",value:0,unit:"部"},{label:"暫不呈現分析",value:0,unit:"筆"}]};
const list = (data: ReportData, url = path) => channelDailyList(url, withObservationLinks(data, url));

test("daily rows keep full title, source, exact citations, people links and provenance without a wide table", () => {
    const data = list(report);
    assert.ok(data);
    const html = renderToStaticMarkup(createElement(ChannelDailyList,{list:data}));
    assert.match(html,/共 49 則/);
    assert.match(html,/第一期開放 &amp; 第二期動工「河岸公園計畫」/);
    assert.ok(html.includes(href.replaceAll("&","&amp;")));
    assert.match(html,/href="\/channels\/39\/ai\/days\?pk=31"/);
    assert.match(html,/引用 2 支影片/);
    assert.match(html,/林文平談園區規劃和未來展望/);
    assert.match(html,/公共建設.*無法判斷.*工期、步道.*台北/);
    assert.ok(html.includes("/people/"+encodeURIComponent("林文平")+"?date=2026-12-13&amp;days=1&amp;channelId=39#timeline"));
    assert.ok(!html.includes("/people/"+encodeURIComponent("未知")));
    assert.doesNotMatch(html,/來源缺漏引用|暫不呈現分析|truncate|line-clamp|<table/);
});

test("dated routes carry partial warnings and multi-day coverage into compact headers", () => {
    const data = channelDailyList(path+"/2026-12-14", {...withObservationLinks(report, path),period:{to:"2026-12-14"},metrics:[{label:"已觀測分析日期",value:3,unit:"天"},{label:"來源缺漏引用",value:2,unit:"部"}]});
    assert.ok(data);
    const html = renderToStaticMarkup(createElement(ChannelDailyList,{list:data}));
    assert.match(html,/3 天有分析/);
    assert.match(html,/來源缺漏引用 2 部/);
    assert.match(html,/href="\/channels\/39\/insights\?date=2026-12-14&amp;days=7"/);
});

test("weekly, empty, mismatched, unsafe or partially upgraded reports use the existing fallback", () => {
    for (const eventHref of [null, "javascript:alert(1)", href.replace("39/","40/"), path+"?pk=31&event=other"]) {
        assert.equal(list({...report,rows:[row,{...row,eventHref}]}),null);
    }
    assert.equal(list({...report,rows:[]}),null);
    assert.equal(list(report,"/channels/39/ai"),null);
    assert.equal(list(report,"/ai/days"),null);
});

test('daily list preserves the model focus and marks adjusted attributions',()=>{
    const data=list({...report,rows:[{...row,focus:'各方對選務的說明',angle:'多方並陳',camp:'泛綠',campEvidence:''}]});
    assert.ok(data);
    const html=renderToStaticMarkup(createElement(ChannelDailyList,{list:data}));
    assert.match(html,/報導焦點.*各方對選務的說明.*報導角度.*多方並陳.*陣營描述.*多方並陳.*核對原始判讀/);
    assert.doesNotMatch(html,/泛綠/);
});
