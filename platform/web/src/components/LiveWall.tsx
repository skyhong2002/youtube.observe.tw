import {WallGrid} from './WallPlayer';
import {eventTabs,familyTabs,wallVariantTabs} from '@/lib/report-navigation';
import { api, rejectMalformedPayload, type Search } from '@/lib/api';
import { Heading, DataNotice, Empty, Unavailable, Tabs } from './ReportUI';
import { ReportMethod } from './ReportMethod';
interface Wall { title:string; notes:string[]; tabs:{label:string;type:number}[]; streams:{id:string;label:string;slot:number}[] }
export async function LiveWall({apiPath,search,path}:{apiPath:string;search:Search;path:string}) {
    const result=await api<Wall>(apiPath,search);
    if(!result.ok)return <Unavailable status={result.status} title="四窗直播"/>;
    const {data,meta}=result.response;
    if(!Array.isArray(data.streams)||data.streams.some(s=>!/^[-_A-Za-z0-9]{11}$/.test(s.id))){rejectMalformedPayload();return <Unavailable status={502} title="四窗直播"/>;}
    return <><Heading title={data.title} meta={meta}/><DataNotice meta={meta}/>{!eventTabs(path,search).length&&<Tabs items={familyTabs(path,search)} active={path}/>}<Tabs label="電視牆頻道組" items={eventTabs(path,search).length?eventTabs(path,search):wallVariantTabs()} active={path}/><Tabs label="電視牆組合" items={data.tabs.map(t=>({label:t.label,href:`${path}?type=${t.type}`}))} active={`${path}?type=${String(search.type||1)}`}/>
        {data.streams.length ? <>
            <p className="mb-3 text-sm text-zinc-600 dark:text-zinc-400">選擇要載入的視窗後才會連線至 YouTube。若無法播放，可在 YouTube 開啟。{data.streams.some(s=>/^直播 \d+$/.test(s.label))&&'這組只提供影片編號。可先核對本站收錄的頻道和標題，無須開啟播放器。'}</p>
            <WallGrid key={JSON.stringify(data.streams)} streams={data.streams}/>
        </> : <Empty title="目前沒有可載入的影片" description="可切換其他分頁查看來源，或稍後再試。"/>}
        <ReportMethod path={path} meta={meta} notes={data.notes}/></>;
}
