import {count} from "@/lib/format";
import {reportStyle as ui} from "@/lib/report-styles";
import {promptPeriod, type OmittedMedia} from "@/lib/ai-day-prompt-preview";

export interface Preview {
    title:string;
    promptVersion:string;
    prompt:string;
    schema:unknown;
    sourceCount:number;
    sourceLimit:number;
    omitted:number;
    bounds?:{min:number;max:number};
    blocked:string|null;
    period?:{from:string;to:string};
    notes:string[];
}

export function promptTypeName(type:string) {
    return type==="week" ? "每週" : type==="todate" ? "累計" : "單日";
}

export function PromptStatus({data,channel=false}:{data:Preview;channel?:boolean}) {
    const reason = data.blocked;
    if (!reason) return null;
    const reasons:Record<string,string> = {
        no_source_videos:"這段期間沒有收錄這個頻道的影片。",
        invalid_source_video_ids:"來源影片編號重複或格式不符，無法可靠引用。",
        no_source_events:"沒有符合條件的媒體事件。",
        daily_source_cap_exceeded:`有摘要的頻道超過 ${count(data.sourceLimit)} 個，無法只用部分頻道產生彙整。`,
        insufficient_source_for_contract:channel
            ? `已納入 ${count(data.sourceCount-data.omitted)} 支影片，少於要求的最低事件數${data.bounds?`（${data.bounds.min} 則）`:""}。`
            : "同一議題至少要有兩家媒體的事件，目前的來源無法配對。",
        prompt_byte_budget_exceeded:"提示詞與來源資料合計超過 800,000 位元組。",
    };
    return <p role="status" className={ui.note}><strong>目前無法產生{channel?"頻道摘要":"跨媒體彙整"}。</strong>{reasons[reason]??"來源未通過檢查，詳見原始條件。"}</p>;
}

/** Only planner inputs already returned by the public API or explicitly allowed on this preview. */
export function PromptDetails({data,filters,omitted=[]}:{data:Preview;filters:[string,string][];omitted?:OmittedMedia[]}) {
    const period = promptPeriod(data.period);
    const parameters:[string,string][] = [...filters,["prompt",data.promptVersion]];
    if (period) parameters.push(["from",period.from],["to",period.to]);
    if (data.blocked) parameters.push(["blocked",data.blocked]);
    const summary = "cursor-pointer py-3 font-medium "+ui.link;
    return <div className="divide-y divide-zinc-200 rounded-xl border border-zinc-300 px-4 text-sm dark:divide-zinc-800 dark:border-zinc-800">
        <details>
            <summary className={summary}>原始條件與技術代碼</summary>
            <ul className="mb-3 flex flex-wrap gap-1.5" aria-label="來源條件">
                {parameters.map(([key,value])=><li className={ui.tag+" min-w-0 wrap-anywhere font-mono"} key={key}>{key}={value}</li>)}
            </ul>
            {omitted.length>0&&<ul className="mb-3 wrap-anywhere">{omitted.map(m=><li key={m.sourcePk}>頻道 #{m.channelId} · <code>{m.reason}</code></li>)}</ul>}
        </details>
        <details>
            <summary className={summary}>完整提示詞與來源資料</summary>
            <textarea className="mb-3 min-h-[420px] w-full resize-y rounded-lg border border-zinc-300 bg-white p-3 font-mono text-[13px] leading-relaxed text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100" readOnly value={data.prompt} aria-label="完整提示詞與來源資料"/>
        </details>
        <details>
            <summary className={summary}>輸出資料格式（JSON）</summary>
            <pre className="mb-3 max-h-96 overflow-auto rounded-lg bg-zinc-50 p-3 font-mono text-xs leading-relaxed dark:bg-zinc-950/60">{JSON.stringify(data.schema,null,2)}</pre>
        </details>
    </div>;
}
