/** The API's stand-in for a stored video without a title; it is not a title that changed. */
const NO_TITLE="影片標題待補";
/** The title the AI read beside the one stored now. It is spelled out only when the two differ;
 * without a recorded title nothing is claimed. */
export function AnalysisTitle({current,original,className=""}:{current:string|null;original?:string;className?:string}){
    if(!original)return null;
    const muted=className+" text-zinc-600 dark:text-zinc-400";
    if(!current||current===NO_TITLE)return <span className={muted}>AI 分析當時標題：{original}</span>;
    if(original.trim()===current.trim())return <span className={muted}>與 AI 分析當時的標題相同</span>;
    return <span className={className+" text-zinc-700 dark:text-zinc-300"}><strong className="font-medium text-amber-800 dark:text-amber-300">標題已變更</strong> · AI 分析當時：{original}</span>;
}
