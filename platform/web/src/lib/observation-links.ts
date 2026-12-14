import {personLabel} from "../../../shared/people";
import type {ReportData} from "./report-contract";
import {queryString} from "./query-string";

/** Keep the original public table values intact. Only the web rendering needs a linked cell. */
export function withObservationLinks(data: ReportData, path: string): ReportData {
    const channel = path.match(/^\/channels\/(\d+)\/(people|ai(?:\/days(?:\/\d{4}-\d{2}-\d{2})?)?)$/);
    if (!channel || !Array.isArray(data.rows)) return data;
    const channelId = channel[1]!;
    if (channel[2]!.startsWith("ai/days")) {
        return {...data, rows:data.rows.map(row =>
            typeof row.title==="string" && typeof row.eventHref==="string" && row.eventHref.startsWith(`/channels/${channelId}/ai/days?`)
                ? {...row, title:{value:row.title,href:row.eventHref}} : row)};
    }
    const dates = data.sections?.find(s=>s.key==="people-matrix")?.rows.map(r=>String(r.date)).filter(date=>/^\d{4}-\d\d-\d\d$/.test(date)).sort();
    const range = dates?.length ? {date:dates.at(-1),days:String(dates.length)} : {};
    const href = (name:string)=>"/people/"+encodeURIComponent(name)+queryString({...range,channelId});
    const link = (row:ReportData["rows"][number])=>typeof row.name==="string" && personLabel(row.name)
        ? {...row,name:{value:row.name,href:href(row.name)}} : row;
    return {...data, rows:data.rows.map(link),
        words:data.words?.map(w=>personLabel(w.term)?{...w,href:href(w.term)}:w),
        sections:data.sections?.map(s=>s.key==="people"?{...s,rows:s.rows.map(link)}:s)};
}
