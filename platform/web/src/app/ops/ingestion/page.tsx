import Link from 'next/link';
import IngestionConsole from './console';
import { privateMetadata } from '@/lib/seo';
export const dynamic = 'force-dynamic';
export const metadata = privateMetadata('資料工作管理');
export default function IngestionPage() {
  return <section className="grid min-w-0 gap-4 py-2">
    <div>
      <h1 className="text-2xl font-semibold tracking-tight">資料工作管理</h1>
      <p className="mt-2 max-w-3xl text-sm text-zinc-600 dark:text-zinc-400">查看可執行工作、檢查參數並加入背景佇列。執行結果請核對工作紀錄；加入佇列不代表資料已更新。這裡使用服務憑證，與個人管理員登入分開；頻道與關鍵字管理請到<Link className="mx-1 underline underline-offset-4" href="/admin">管理後台</Link>。</p>
    </div>
    <IngestionConsole />
  </section>;
}
