import AdminTabs from '../../admin/AdminTabs';
import IngestionConsole from './console';
import { privateMetadata } from '@/lib/seo';
export const dynamic = 'force-dynamic';
export const metadata = privateMetadata('資料工作管理');
export default function IngestionPage() {
  return <section className="grid min-w-0 gap-4 py-2">
    <div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2"><h1 className="text-2xl font-semibold tracking-tight">資料工作管理</h1><AdminTabs/></div>
      <p className="mt-2 max-w-3xl text-sm text-zinc-600 dark:text-zinc-400">查看可執行工作、檢查參數並加入背景佇列。執行結果請核對工作紀錄；加入佇列不代表資料已更新。</p>
      <p className="mt-2 inline-block rounded-md bg-zinc-100 px-2 py-1 text-sm dark:bg-zinc-800"><strong className="font-semibold">使用服務憑證</strong>，與個人帳號的登入狀態無關。</p>
    </div>
    <IngestionConsole />
  </section>;
}
