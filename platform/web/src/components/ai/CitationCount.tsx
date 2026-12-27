import {count} from "@/lib/format";
import type {CitationTally} from "@/lib/ai-topic-sources";

/** Citations and distinct videos side by side, so neither number is read as the other. */
export function CitationCount({tally}:{tally:CitationTally}){
    return <><span className="whitespace-nowrap">{count(tally.references)} 次影片引用</span>
        {tally.distinct===null?<span>（清單超過讀取上限，無法去重）</span>
            :<span className="whitespace-nowrap">（去重後 {count(tally.distinct)} 支）</span>}
        {tally.invalid>0&&<span className="whitespace-nowrap"> · {count(tally.invalid)} 個編號無效</span>}</>;
}
