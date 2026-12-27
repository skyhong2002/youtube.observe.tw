import type {CSSProperties,ReactNode} from 'react';

// Filter the existing rows/columns in place. Links, keyboard navigation and
// the API's order survive toggling, even before the charts hydrate.
export function ReportDateFilter({label,known,total,ranking=false,paged=false,children}:{
 label:string;known:number;total:number;ranking?:boolean;paged?:boolean;children:ReactNode;
}){
 if(!known||known===total)return <>{children}</>;
 return <div className="min-w-0 [&:has(>label>input:checked)]:[--shown-dates:var(--known-dates)] [&:has(>label>input:checked)_[data-date-gap]]:hidden! [&:has(>label>input:checked)_[data-shared-status]]:hidden! [&:has(>label>input:checked)_[data-filter-note]]:block"
  style={{'--known-dates':known} as CSSProperties}>
  <label className="group/filter inline-flex min-h-11 max-w-full cursor-pointer flex-wrap items-center gap-x-2 text-sm">
   <input type="checkbox" defaultChecked className="size-4 accent-brand-700"/>
   <span><span className="sr-only">{label}，</span>{paged?'本頁':''}只看{ranking?'有排名':'有值'}日（{known} / {total} 天）</span>
   <span className="text-xs text-zinc-600 group-has-[:checked]/filter:hidden dark:text-zinc-400">完整時間軸</span>
   <span className="hidden text-xs text-zinc-600 group-has-[:checked]/filter:inline dark:text-zinc-400">取消勾選看全部</span>
  </label>
  {children}
 </div>;
}
