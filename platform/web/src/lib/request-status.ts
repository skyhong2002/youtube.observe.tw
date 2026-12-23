import { parseBoardRequest } from "./boards";
import { SEARCH_MAX_LENGTH } from "../../../shared/report-limits";
import { numericAiDailyEventId } from "./routes";

/** The one condition to correct in place. `drop` removes conditions that have no plain input. */
export type QueryRepair =
    | { kind: "number"; name: string; label: string; min: number; max: number }
    | { kind: "dates" } | { kind: "sort" } | { kind: "search" }
    | { kind: "drop"; names: string[]; action: string };
/** `backHref` is set when the path itself cannot be reopened without its query. */
export type InvalidRequest = { status: number; message: string; backHref?: "/ai/days" | "/videos"; repair?: QueryRepair };

/** Validate before React streaming commits a successful HTTP status. */
export function reportRequestStatus(url: URL): InvalidRequest | null {
    const dailyEventId = numericAiDailyEventId(url.pathname);
    if (dailyEventId !== null) {
        const events = url.searchParams.getAll("event");
        // Match the API's string/trim/UTF-16 length checks, rejecting duplicates too.
        if (!url.pathname.startsWith("/ai/") || !Number.isSafeInteger(Number(dailyEventId)) || Number(dailyEventId) < 1 ||
            events.length !== 1 || !events[0].trim() || events[0].length > 256)
            return { status: 400, message: "請從 AI 每日摘要選擇事件；事件名稱不可空白、重複或超過 256 字元。", backHref: "/ai/days" };
    }
    const videoList=/^\/(?:videos|tags(?:\/\d+)?\/videos|channels\/\d+\/videos|keywords\/[^/]+\/videos)\/?$/.test(url.pathname);
    if(videoList){
        const invalid=(repair?:QueryRepair,message="請檢查篩選條件的格式，同一欄位只能提交一次。")=>({status:400,message,repair});
        const labels:Record<string,string>={limit:'顯示筆數',offset:'起始位置',hours:'最近幾小時',min:'至少觀看數',channelId:'頻道編號',days:'往前日數'};
        const drops:Record<string,string>={offset:'從第一頁重新查詢',channelId:'移除指定頻道並套用',channelIds:'移除來源頻道並套用',tagid:'移除「同時符合」分類並套用',or:'移除「任一分類」並套用',not:'移除排除分類並套用'};
        const drop=(name:string):QueryRepair=>({kind:'drop',names:[name],action:drops[name]!});
        const exactWindow:QueryRepair={kind:'drop',names:['since','until','rankingPool'],action:'移除排行時間窗並套用'};
        const numeric:Record<string,[number,number]>={limit:[1,1000],offset:[0,100000],hours:[1,8760],min:[0,Number.MAX_SAFE_INTEGER],channelId:[1,Number.MAX_SAFE_INTEGER],...(url.pathname.startsWith('/keywords/')?{days:[1,90] as [number,number]}:{})};
        for(const [key,[min,max]]of Object.entries(numeric)){const repair:QueryRepair=drops[key]?drop(key):{kind:'number',name:key,label:labels[key]!,min,max};const values=url.searchParams.getAll(key);if(values.length>1)return invalid(repair);const v=values[0];if(v===undefined||(v===''&&!['limit','offset'].includes(key)))continue;if(!/^\d+$/.test(v)||!Number.isSafeInteger(Number(v))||Number(v)<min||Number(v)>max){
            return invalid(repair,`${labels[key]}須為 ${min} 至 ${max} 的整數。`);
        }}
        const one=(key:string)=>url.searchParams.getAll(key).length<=1;
        for(const key of ['column','from','to','since','until','rankingPool','q','tagid','or','not','channelIds'])if(!one(key))return invalid(
            key==='column'?{kind:'sort'}:key==='q'?{kind:'search'}:key==='from'||key==='to'?{kind:'dates'}:drops[key]?drop(key):exactWindow);
        const since=url.searchParams.get('since'),until=url.searchParams.get('until'),pool=url.searchParams.get('rankingPool');
        const exact=!!since||!!until,utc=(v:string|null)=>!!v&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.000Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
        if(exact&&(!utc(since)||!utc(until)||Date.parse(since!)>=Date.parse(until!)||Date.parse(until!)>Date.now()||Date.parse(until!)-Date.parse(since!)>90*86400000||['from','to','days','hours'].some(k=>!!url.searchParams.get(k))))return invalid(exactWindow,"排行時間窗無效或混用了日期條件。請從熱門標籤排行重新選取期間。");
        if(pool!==null&&(pool!=='early'||!exact||!url.pathname.startsWith('/keywords/')))return invalid(exactWindow);
        const column=url.searchParams.get('column');if(column&&!['publishedAt','viewCount','likeCount','commentCount'].includes(column))return invalid({kind:'sort'},'請選擇最新發布、觀看數、喜歡數或留言數排序。');
        const from=url.searchParams.get('from'),to=url.searchParams.get('to');for(const d of [from,to])if(d&&(!/^\d{4}-\d{2}-\d{2}$/.test(d)||!Number.isFinite(Date.parse(d))||new Date(d).toISOString().slice(0,10)!==d))return invalid({kind:'dates'},'日期須為有效的年、月、日，例如 2026-10-11。');if(from&&to&&from>to)return invalid({kind:'dates'},'結束日期早於開始日期。請調整日期，其他查詢條件會一併套用。');
        if((url.searchParams.get('q')||'').length>SEARCH_MAX_LENGTH)return invalid({kind:'search'},`搜尋文字最多 ${SEARCH_MAX_LENGTH} 字元。`);
        for(const key of ['tagid','or','not','channelIds']){const v=url.searchParams.get(key);if(v&&(v.length>256||v.split(',').some(n=>!/^\d+$/.test(n)||!Number.isSafeInteger(Number(n))||Number(n)<1)||(key==='channelIds'&&new Set(v.split(',')).size>20)))return invalid(drop(key));}
    }
    if (/^\/videos\/[^/]+\/analytics\/?$/.test(url.pathname)) {
        const id = url.pathname.split('/')[2];
        const limits = url.searchParams.getAll('limit');
        if (!/^[A-Za-z0-9_-]{1,32}$/.test(id))
            return { status: 400, message: "影片識別碼格式不正確。請從影片觀測重新選擇影片。", backHref: "/videos" };
        if (limits.length > 1 ||
            (limits.length === 1 && (!/^\d+$/.test(limits[0]) || Number(limits[0]) < 1 || Number(limits[0]) > 200)))
            return { status: 400, message: "顯示筆數須為 1 至 200 的整數。",
                repair: { kind: "number", name: "limit", label: "顯示筆數", min: 1, max: 200 } };
    }
    if (/^\/boards(?:\/view)?\/?$/.test(url.pathname) && !parseBoardRequest(url.searchParams))
        {
            const dates = ['from','to'].map(key=>url.searchParams.get(key));
            const malformed = dates.some(date=>date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10)!==date));
            // Repair a date-only URL without reflecting or discarding any private board settings.
            const dateOnly = [...url.searchParams.keys()].every(key=>key==='from'||key==='to');
            return {status:400,...(dateOnly?{repair:{kind:'dates' as const}}:{}),message:malformed ? "看板篩選條件無效。發布日期須為有效日期，例如 2026-10-11。" :
                dates[0] && dates[1] && dates[0]>dates[1] ? "看板篩選條件無效。發布迄日早於起日。" :
                "看板篩選條件無效。請確認分類、日期與文字長度，且不要重複參數。"};
        }
    return null;
}
