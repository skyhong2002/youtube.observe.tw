export type TableScrollPosition='none'|'start'|'middle'|'end';

/** Optional mobile guidance for wide comparison matrices. No geometry is guessed
 * during SSR: only an actually measured overflow receives a scrolling hint. */
export function TableScrollHint({position,allSizes=false,latestAtEnd=false}:{position:TableScrollPosition|undefined;allSizes?:boolean;latestAtEnd?:boolean}){
 if(position===undefined||position==='none')return null;
 const hint=latestAtEnd
  ? position==='end'?'已到最新日期，向左查看較早日期。':position==='start'?'已到最早日期，向右查看較新日期。':'向左看較早日期，向右看較新日期。'
  :'左右捲動表格可查看其餘欄位。';
 return <p className={'px-1 py-1.5 text-xs text-zinc-600 dark:text-zinc-400'+(allSizes?'':' sm:hidden')}>{hint}</p>;
}
