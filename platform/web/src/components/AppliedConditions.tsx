import type {ReactNode} from 'react';

/** The closed row above a filter form, inside `<details className="group/applied">`: every applied condition in words, then
 * the way to change them. On the narrowest phones the conditions take their own line instead of a squeezed middle column. */
export function AppliedConditions({children,label='已套用'}:{children:ReactNode;label?:string}){
    return <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 py-2 text-sm max-[359px]:flex-wrap max-[359px]:gap-y-0.5 [&::-webkit-details-marker]:hidden">
        <span className="shrink-0 font-semibold">{label}</span>
        <span className="min-w-0 flex-1 leading-relaxed [overflow-wrap:anywhere] max-[359px]:order-last max-[359px]:basis-full">{children}</span>
        <span className="ml-auto shrink-0 text-brand-700 dark:text-brand-300"><span className="group-open/applied:hidden">修改條件 ▾</span><span className="hidden group-open/applied:inline">收合條件 ▴</span></span>
    </summary>;
}
