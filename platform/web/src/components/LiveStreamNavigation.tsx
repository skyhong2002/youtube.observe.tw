import Link from 'next/link';

const views = [
    {id: 'current', href: '/live/current', label: '即時直播'},
    {id: 'upcoming', href: '/live/upcoming', label: '直播預告'},
] as const;

export function LiveStreamNavigation({current}: {current?: typeof views[number]['id']}) {
    return (
        <nav aria-label="直播觀測" className="mb-4 flex flex-wrap gap-2">
            {views.map(view => (
                <Link
                    key={view.id}
                    href={view.href}
                    prefetch={false}
                    aria-current={current === view.id ? 'page' : undefined}
                    className={`inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold aria-[current=page]:underline aria-[current=page]:underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 dark:focus-visible:outline-brand-400 ${(current ?? 'current') === view.id
                        ? 'border-brand-200 bg-brand-50 text-brand-800 hover:bg-brand-100 dark:border-brand-900 dark:bg-brand-950 dark:text-brand-200 dark:hover:bg-brand-900'
                        : 'border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800'}`}
                >
                    {view.id === 'current' && <span aria-hidden="true" className="size-2 rounded-full bg-brand-600 dark:bg-brand-400" />}
                    {view.label}
                </Link>
            ))}
        </nav>
    );
}
