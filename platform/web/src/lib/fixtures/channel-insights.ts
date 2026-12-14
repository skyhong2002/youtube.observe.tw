import type {ChannelInsights, PeopleTrend, ToneCounts} from "../../../../shared/people";
import {channelEventHref} from "../../../../shared/channel-event-link";
import type {ReportMeta} from "../api";

export const channelInsightsMeta: ReportMeta = {
    schemaVersion: 1, timezone: "Asia/Taipei", source: "mariadb", dataset: "fixture",
    requestedAt: "2026-12-14T09:23:00+08:00", updatedAt: "2026-12-14T00:05:00+08:00",
    coverage: {channelId: 39}, warnings: [],
};

const tones = (positive: number, negative: number, neutral: number): ToneCounts =>
    ({正面: positive, 負面: negative, 中立: neutral, 混合: 0, 無法判斷: 0});
const trend: PeopleTrend[] = [4, 8, null, 12, 7, 11, 8].map((events, i) => ({
    date: "2026-12-" + String(7 + i).padStart(2, "0"),
    events, videos: events === null ? null : events * 2,
    tones: events === null ? null : tones(2, i % 3, 2),
}));
const title = "市府公布河岸公園改造計畫，明年開放第一期園區";
const channelId = 39, channelTitle = "示範新聞 LIVE", date = "2026-12-13";
export const channelInsightsFixture: ChannelInsights = {
    channelId, channelTitle, events: 50, videos: 100, trend, tones: tones(12, 4, 12),
    coverage: {from: "2026-12-07", to: date, days: 7, observedDays: 6, channels: 1, sources: 6,
        withheldSources: 1, unresolvedVideos: 2, updatedAt: channelInsightsMeta.updatedAt},
    angles: [{label: "其他描述", events: 29, videos: 48}, {label: "台灣", events: 14, videos: 27},
        {label: "中國", events: 5, videos: 21}, {label: "無法判斷", events: 2, videos: 4}],
    camps: [{label: "無法判斷", events: 31, videos: 54}, {label: "泛綠", events: 9, videos: 20},
        {label: "泛藍", events: 8, videos: 21}, {label: "泛白", events: 2, videos: 5}],
    categories: [{label: "政治", events: 18, videos: 40}, {label: "國際", events: 15, videos: 26},
        {label: "地方", events: 11, videos: 24}, {label: "生活", events: 6, videos: 10}],
    ranking: ["林文平", "方怡欣", "王哲安", "宋家明", "趙蓉"].map((name, i) => ({
        name, events: 12 - i, videos: 24 - i * 2, channels: 1, latestDate: date,
        trend: trend.map((p, day) => ({...p, events: p.events === null ? null : [1,2,0,3,1,3,2][day]! - (i > 0 && day < i ? 1 : 0)})),
        tones: i === 4 ? tones(0, 0, 0) : tones(5 - i, i, 3),
    })),
    timeline: [{date, channelId, channelTitle, title,
        description: "林文平今日說明第一期施工範圍及開放時程，園區將增設步道與無障礙設施。",
        category: "地方", camp: "無法判斷", angle: "地方建設", people: ["林文平"],
        href: channelEventHref({channelId, pk: 971, event: title, item: 0}), model: "示範模型",
        videos: [{videoId: "AbCdEfGh123", title: "林文平公布第一期開放日期"}],
        evidence: [{name: "林文平", videoId: "AbCdEfGh123", tone: "中立", confidence: "高",
            excerpt: "林文平公布第一期開放日期", reason: "事實陳述", version: "title-tone-v1"}]}],
    total: 50, offset: 0, limit: 20,
};
