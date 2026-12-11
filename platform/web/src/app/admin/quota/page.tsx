import ReaderGate from '@/app/my/ReaderGate';
import PageMethod from '@/components/PageMethod';
import {methodHeading,methodList,methodTerm} from '@/components/method/styles';
import Quota from './Quota';
export const dynamic='force-dynamic';
export const metadata={title:'API 額度',robots:{index:false,follow:false}};
export default function Page(){
 return <>
  <ReaderGate next="/admin/quota" admin><Quota/></ReaderGate>
  <PageMethod>
   <h3 className={methodHeading}>YouTube API 額度</h3>
   <p>YouTube Data API 每個 Google Cloud 專案每天有固定額度，在美國太平洋時間午夜重置。背景工作每送出一次請求就先記一筆，失敗或重試也算，所以這裡的數字不會少於 Google 實際計算的用量。</p>
   <dl className={methodList}>
    <dt className={methodTerm}>總用量</dt><dd>所有 key 合計的上限，另外也包含播放清單擁有者帳號的寫入（每次 50 單位）。</dd>
    <dt className={methodTerm}>各 key</dt><dd>每把 key 各自的當日上限。工作每次挑當天用得最少的 key，讓兩把平均消耗；某把用滿或 Google 回報已用完，就只用其他 key。指紋是 key 的雜湊前 12 碼，不是 key 本身。</dd>
    <dt className={methodTerm}>留言抓取</dt><dd>從總用量切出的子上限，避免留言工作用掉影片與直播需要的額度。</dd>
   </dl>
  </PageMethod>
 </>;
}
