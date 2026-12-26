'use client';
import {usePathname} from 'next/navigation';
import SectionTabs from '@/components/SectionTabs';
// 事件與頻道審核 (/admin/editorial) is hidden on 2026-10-18: manual event curation is not used
// and production writes are off. Its code stays; next.config.ts redirects the path to /admin.
const tabs=[['/admin','內容與頻道'],['/admin/keywords','關鍵字覆核'],['/admin/users','帳號'],['/admin/quota','API 額度'],['/ops/ingestion','資料工作']];
// Where that redirect is not in force the page still says where it is, instead of showing no current tab.
const EDITORIAL=['/admin/editorial','事件與頻道審核'];
export const adminTabs=(path:string)=>path===EDITORIAL[0]?[...tabs,EDITORIAL]:tabs;
export default function AdminTabs(){const path=usePathname().replace(/\/$/,'');return <SectionTabs label="管理功能" className="mt-0" tabs={adminTabs(path).map(([href,label])=>({href:href!,label:label!,current:href===path}))}/>;}
