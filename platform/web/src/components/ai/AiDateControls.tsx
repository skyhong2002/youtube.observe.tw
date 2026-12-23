import Link from "next/link";
import {Suspense,type ReactNode} from "react";
import type {Search} from "@/lib/api";
import {findAiDate,type AiDateEvidence,type AiDateQuery} from "@/lib/ai-date-evidence";
import {taipeiToday} from "@/lib/ai-hours-board";
import {reportStyle as ui} from "@/lib/report-styles";

const minor="text-zinc-600 dark:text-zinc-400";
/** Open any day directly. A plain GET form, so it also works without scripts; `keep` lists the
 * conditions the target accepts. */
type Step={href:string;label:string};
function StepLink({to,back=false}:{to:Step;back?:boolean}) {
    return <Link href={to.href} prefetch={false} title={to.label}
        aria-label={(back?"前一期 ":"後一期 ")+to.label}
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg border border-zinc-300 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
        <span aria-hidden="true" className="text-lg">{back?"←":"→"}</span>
    </Link>;
}
export function DateJump({action,date,keep={},children,previous,next}:{action:string;date:string|null;keep?:Search;children?:ReactNode;previous?:Step;next?:Step}){
    return <form key={date} action={action} method="get" className="flex min-w-0 max-w-full flex-wrap items-center gap-2 text-sm max-sm:w-full">
        {Object.entries(keep).map(([name,value])=>typeof value==="string"&&value?<input key={name} type="hidden" name={name} value={value}/>:null)}
        <div className="flex min-w-0 max-w-full items-center gap-1 max-sm:flex-1 max-sm:basis-64">
            {previous&&<StepLink to={previous} back/>}
            <label className={"flex min-w-0 items-center gap-2 max-sm:flex-1 "+minor}>
                <span className={previous?"sr-only":"whitespace-nowrap"}>指定日期</span>
                <input className={ui.input+" min-w-0 max-sm:w-full"} type="date" name="date" required max={taipeiToday()} defaultValue={date??undefined}/>
            </label>
            {next&&<StepLink to={next}/>}
            <button className={ui.button+" shrink-0"} type="submit">前往</button>
        </div>
        {children}
    </form>;
}

/** `found` undefined = still checking, null = nothing could be confirmed. */
export function AiDateHint({found,kept}:{found?:AiDateEvidence|null;kept?:string}){
    if(!found)return <p className={"mt-2 leading-relaxed "+minor} role={found===undefined?"status":undefined}>
        {found===undefined?"正在核對其他有資料的日期。":"目前無法確認其他有資料的日期。"}
    </p>;
    const daily=found.status==="daily";
    return <div className="mt-3">
        <p className={minor}>{daily?"每日議題可確認有資料的日期":"可確認有資料的日期"}</p>
        <p className="mt-0.5 tabular-nums"><strong className="text-base">{found.period}</strong> · {found.detail}</p>
        <Link className={ui.primary+" mt-3 tabular-nums max-sm:w-full"} href={found.href} prefetch={false}>{daily?`看 ${found.period} 每日議題`:`切換到 ${found.period}`}</Link>
        <p className={"mt-2 text-[13px] leading-relaxed "+minor}>{daily?"這份報表當日未必有資料。":kept&&`保留${kept}。`}其他日子仍可能有資料。</p>
    </div>;
}
async function Loader({query,kept}:{query:AiDateQuery;kept?:string}){
    // Loaded here so the boards stay renderable without the server-only API client.
    const client=await import("@/lib/api").catch(()=>null);
    return <AiDateHint kept={kept} found={client&&await findAiDate(client.api,query)}/>;
}
/** An empty AI report: what is missing, one date that was read back, then other ways in. */
export function AiDateEmpty({title,description,query,kept,children}:{title:string;description:string;query:AiDateQuery;kept?:string;children?:ReactNode}){
    return <section className="rounded-lg border border-zinc-300 bg-zinc-50 p-4 text-sm sm:p-5 dark:border-zinc-700 dark:bg-zinc-900/60">
        <h2 className="text-base font-semibold tabular-nums">{title}</h2>
        <p className={"mt-1 leading-relaxed "+minor}>{description}</p>
        <Suspense fallback={<AiDateHint kept={kept}/>}><Loader query={query} kept={kept}/></Suspense>
        {children&&<nav aria-label="其他查法" className="mt-3 flex flex-wrap gap-x-5 border-t border-zinc-200 pt-2 dark:border-zinc-700 [&>a]:inline-flex [&>a]:min-h-11 [&>a]:items-center">{children}</nav>}
    </section>;
}
