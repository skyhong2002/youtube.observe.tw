'use client';

import { useState, type ReactNode } from 'react';

/** Keep the native GET form (including with JS off). A reversed range is
 * correctable here without losing the rest of a research query to a 400. */
export function ReportFilterForm({path, children, alignEnd=false}: {path:string; children:ReactNode; alignEnd?:boolean}) {
    const [reversed, setReversed] = useState(false);
    return <form className={`my-4 flex flex-wrap gap-2 text-sm ${alignEnd?"items-end":"items-center"}`} action={path} method="get"
        onChange={event => {
            if (event.target instanceof HTMLSelectElement || (event.target instanceof HTMLInputElement && ['from', 'to'].includes(event.target.name))) setReversed(false);
        }}
        onSubmit={event => {
            const form = event.currentTarget;
            const from = form.querySelector<HTMLInputElement>('input[type=date][name=from]');
            const to = form.querySelector<HTMLInputElement>('input[type=date][name=to]');
            // These reports use metricPeriod, which orders both bounds before querying.
            const ordersBounds = /^\/(?:tags(?:\/\d+)?\/trends|groups\/[^/]+\/(?:ranking|trends))$/.test(path);
            if (!ordersBounds && from?.value && to?.value && from.value > to.value) {
                event.preventDefault();
                setReversed(true);
                const details = to.closest('details');
                if (details) details.open = true;
                to.focus();
            }
        }}>
        {children}
        {reversed && <p role="alert" className="basis-full text-brand-700 dark:text-brand-300">
            結束日期早於開始日期。請調整日期後再套用，其他條件已保留。
        </p>}
    </form>;
}
