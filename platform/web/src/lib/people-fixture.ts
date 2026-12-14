/** Synthetic rendering/test input. No production page imports this file. */
import type {PeopleEvent, PeopleReport, PersonRanking, PersonReport, ToneCounts} from "../../../shared/people";
import type {ReportMeta} from "./api";
import {channelEventHref} from "../../../shared/channel-event-link";

export const peopleMeta: ReportMeta = {
    schemaVersion: 1, requestedAt: "2026-12-14T09:00:00+08:00", updatedAt:"2026-12-14T08:00:00+08:00",
    timezone:"Asia/Taipei", source:"mariadb", dataset:"fixture", coverage:{}, warnings:[],
};
const empty: ToneCounts = {正面:0, 負面:0, 中立:0, 混合:0, 無法判斷:0};
const coverage = {
    from:"2026-12-07",to:"2026-12-13",days:7,observedDays:6,channels:3,sources:18,
    withheldSources:0,unresolvedVideos:0,updatedAt:peopleMeta.updatedAt,
};
const subject = "林子晴";
const tones = {...empty, 正面:1, 中立:1, 混合:1};
function ranking(name: string, values: (number | null)[], channels: number, counts = empty): PersonRanking {
    const trend = values.map((events,i) => ({
        date:"2026-12-"+String(i+7).padStart(2,"0"),events,videos:events,
        tones:events == null ? null : name === subject && i === 6 ? counts : empty,
    }));
    const events = values.reduce<number>((a,b) => a + (b ?? 0),0);
    return {name,events,videos:events,channels,latestDate:trend.at(-1)!.date,tones:counts,trend};
}
const lead = ranking(subject,[1,0,null,2,1,2,3],3,tones);
export const peopleReport: PeopleReport = {
    coverage,offset:0,limit:20,total:5,ranking:[
        lead, ranking("王立新",[1,0,null,0,1,3,1],3),
        ranking("華生 Alex Watson",[0,2,null,1,0,0,2],2),
        ranking("陳春美",[0,1,null,1,1,0,1],2), ranking("潘亭芳",[0,0,null,0,0,0,1],1),
    ],
};
function sample(channelId: number, channelTitle: string, title: string, description: string, excerpt: string,
    tone: "正面" | "中立" | "混合", reason: string): PeopleEvent {
    const videoId = "fixture000"+channelId;
    return {
        title,description,category:"地方",camp:"無法判斷",angle:"地方建設",people:[subject,"王立新"],
        date:coverage.to,channelId,channelTitle,model:"範例模型",
        href:channelEventHref({channelId,pk:700+channelId,event:title,item:0}),
        videos:[{videoId,title:excerpt}],evidence:[{
            name:subject,videoId,tone,confidence:"高",excerpt,reason,version:"title-tone-v1",
        }],
    };
}
export const personReport: PersonReport = {
    ...lead, coverage, offset:0, limit:3, total:lead.events,
    media:[
        {channelId:1,channelTitle:"晨光新聞",events:4,videos:4,tones:{...empty,正面:1}},
        {channelId:2,channelTitle:"地方觀察",events:3,videos:3,tones:{...empty,中立:1}},
        {channelId:3,channelTitle:"城市週報",events:2,videos:2,tones:{...empty,混合:1}},
    ],
    timeline:[
        sample(1,"晨光新聞","溪畔步道整修完成，林子晴邀居民參與導覽",
            "林子晴與王立新介紹無障礙步道的新設施，週末將舉辦首場社區導覽。","林子晴打造友善步道獲肯定","正面","標題肯定"),
        sample(2,"地方觀察","市立圖書館公布夜間開放時段",
            "館方與社區代表宣布延長試辦夜間自習室。","林子晴宣布延長試辦期","中立","事實陳述"),
        sample(3,"城市週報","行人空間改善引起街區討論",
            "居民討論街區步行環境的改變與商家回饋。","林子晴新規劃改善人行道，停車配套仍待加強","混合","褒貶並陳"),
    ],
};
