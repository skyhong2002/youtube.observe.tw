import PageMethod from '@/components/PageMethod';
import {methodHeading} from '@/components/method/styles';
import KeywordReviewAccess from './console';
export const dynamic='force-dynamic';
export const metadata={title:'關鍵字覆核',robots:{index:false,follow:false}};
export default function Page(){
 return <>
  <p className="mb-4 text-sm text-zinc-600 dark:text-zinc-400">管理哪些關鍵字不出現在熱門標籤排行，並查看每次保留或排除的紀錄。現在能做哪些事，請看「目前狀態」。</p>
  <section className="grid max-w-4xl gap-4"><KeywordReviewAccess/></section>
  <PageMethod><h3 className={methodHeading}>關鍵字覆核</h3><p>管理員從熱門標籤排行排除的關鍵字列在這裡；現在能否恢復、決定是否已套用到排行，以「目前狀態」為準。下方的覆核紀錄記錄保留／排除提案與決定：排行顯示的已核准決定在套用開啟時影響熱門標籤排行，文字比對決定只記錄；原始詞彙池與命中證據不會被改寫。</p></PageMethod>
 </>;
}
