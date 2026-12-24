import {Suspense} from 'react';
import {WallGrid,WallSourceCheck,WallSourceMissing,WallSourceRecord} from './WallPlayer';
import {wallLookups,type WallLookup} from '@/lib/wall-sources';
import {eventTabs,familyTabs,wallVariantTabs} from '@/lib/report-navigation';
import { api, rejectMalformedPayload, type Search } from '@/lib/api';
import { Heading, DataNotice, Empty, Unavailable, Tabs } from './ReportUI';
import { ReportMethod } from './ReportMethod';
interface Wall { title:string; notes:string[]; tabs:{label:string;type:number}[]; streams:{id:string;label:string;slot:number}[] }
/** One slot's stored channel, title and last observation. A read that failed leaves the reader's own check. */
export async function WallSource({id,label,lookup}:{id:string;label:string;lookup?:Promise<WallLookup>}) {
    const found=await lookup??'unchecked';
    return found==='unchecked'?<WallSourceCheck id={id} label={label}/>:found==='missing'?<WallSourceMissing/>:<WallSourceRecord record={found}/>;
}
export async function LiveWall({apiPath,search,path}:{apiPath:string;search:Search;path:string}) {
    const result=await api<Wall>(apiPath,search);
    if(!result.ok)return <Unavailable status={result.status} title="四窗直播"/>;
    const {data,meta}=result.response;
    if(!Array.isArray(data.streams)||data.streams.some(s=>!/^[-_A-Za-z0-9]{11}$/.test(s.id))){rejectMalformedPayload();return <Unavailable status={502} title="四窗直播"/>;}
    // Started before anything renders, so the slots share one wait and the page never blocks on them.
    const lookups=wallLookups(api,data.streams.map(s=>s.id));
    const sources=Object.fromEntries(data.streams.map(s=>[s.slot,<Suspense key={s.id} fallback={<p className="px-4 pb-2 text-sm text-zinc-600 dark:text-zinc-300">正在讀取本站收錄資料…</p>}>
        <WallSource id={s.id} label={s.label} lookup={lookups.get(s.id)}/>
    </Suspense>]));
    return <><Heading title={data.title} meta={meta}/><DataNotice meta={meta}/>{!eventTabs(path,search).length&&<Tabs items={familyTabs(path,search)} active={path}/>}<Tabs label="電視牆頻道組" items={eventTabs(path,search).length?eventTabs(path,search):wallVariantTabs()} active={path}/><Tabs label="電視牆組合" items={data.tabs.map(t=>({label:t.label,href:`${path}?type=${t.type}`}))} active={`${path}?type=${String(search.type||1)}`}/>
        {data.streams.length ? <>
            <p className="mb-3 text-sm text-zinc-600 dark:text-zinc-400">選擇要載入的視窗後才會連線至 YouTube。若無法播放，可在 YouTube 開啟。頻道、標題與觀測時間取自本站收錄資料，不代表目前仍在直播。</p>
            <WallGrid key={JSON.stringify(data.streams)} streams={data.streams} sources={sources}/>
        </> : <Empty title="目前沒有可載入的影片" description="可切換其他分頁查看來源，或稍後再試。"/>}
        <ReportMethod path={path} meta={meta} notes={data.notes}/></>;
}
