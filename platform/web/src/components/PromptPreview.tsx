import {familyTabs} from "@/lib/report-navigation";
import {api,type Search} from "@/lib/api";
import {count,first} from "@/lib/format";
import {promptPeriod} from "@/lib/ai-day-prompt-preview";
import {Heading,DataNotice,Unavailable,Tabs,Metric} from "./ReportUI";
import {ReportMethod} from "./ReportMethod";
import {PromptDetails,PromptStatus,promptTypeName,type Preview} from "./ai/PromptDetails";

export async function PromptPreview({apiPath,search,path}:{apiPath:string;search:Search;path:string}){
    const result=await api<Preview>(apiPath,search);
    if(!result.ok)return <Unavailable status={result.status} title="AI 讀取資料" path={path} search={search}/>;
    const {data,meta}=result.response;
    const period=promptPeriod(data.period),type=first(search.type)||"oneday";
    const {channelTitle,channelId}=meta.coverage;
    const title=channelTitle ? `${channelTitle} · AI 讀取資料` : data.title;
    const filters:[string,string][]=[["type",type],["limit",String(data.sourceLimit)]];
    if(channelId)filters.unshift(["channelId",String(channelId)]);
    return <>
        <Heading title={title} meta={meta} lead={period&&`${period.from} 00:00:00 至 ${period.to} 23:59:59 · 台北時間`}/>
        <DataNotice meta={meta}/>
        <Tabs items={familyTabs(path,search,meta.coverage)} active={path}/>
        <div className="space-y-4">
            <p className="text-sm leading-relaxed">預覽{promptTypeName(type)}摘要的提示詞。依這個頻道在所選期間發布的影片標題整理事件，按累計觀看由高到低選取，每則事件都要引用來源影片。此頁只預覽，不會呼叫模型或寫入資料。</p>
            <section className="grid gap-3 sm:grid-cols-3" aria-label="提示詞統計">
                <Metric label="期間收錄影片" value={count(data.sourceCount)} unit="支" detail={`來源上限 ${count(data.sourceLimit)} 支`}/>
                <Metric label="納入提示詞" value={count(data.sourceCount-data.omitted)} unit="支" detail={`未納入 ${count(data.omitted)} 支`}/>
                <Metric label="要求輸出的事件數" value={data.bounds?`${data.bounds.min} – ${data.bounds.max}`:"—"} unit="則" detail="每則至少引用 1 支影片"/>
            </section>
            <PromptStatus data={data} channel/>
            <PromptDetails data={data} filters={filters}/>
        </div>
        <ReportMethod path={path} meta={meta} notes={data.notes}/>
    </>;
}
