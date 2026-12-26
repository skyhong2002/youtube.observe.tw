import type {ReactNode} from 'react';

/** Periods nobody has checked stay one step away, so an empty page never leads straight to another. */
export function Trials({label='改查其他期間',summary='試查其他期間（未確認有資料）',children}:{label?:string;summary?:string;children:ReactNode}) {
    return <details className="text-sm">
        <summary className="w-fit cursor-pointer py-3 text-zinc-600 dark:text-zinc-300">{summary}</summary>
        <nav aria-label={label} className="flex flex-wrap gap-2 pb-1">{children}</nav>
    </details>;
}
