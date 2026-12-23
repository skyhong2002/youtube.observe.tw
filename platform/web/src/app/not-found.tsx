import Link from 'next/link';
import { StatusCard, statusSecondary } from '@/components/StatusCard';
import { reportStyle as ui } from '@/lib/report-styles';

export default function NotFound() {
    return <StatusCard heading="h1" eyebrow="404" title="找不到這個頁面"
        actions={<>
            <Link className={ui.primary} href="/">回到總覽</Link>
            <Link className={statusSecondary} href="/videos">搜尋影片</Link>
            <Link className={statusSecondary} href="/groups">全部群組</Link>
        </>}>
        <p>網址可能已變更，或這筆資料尚未收錄。可以用影片標題或頻道名稱重新查找。</p>
    </StatusCard>;
}
