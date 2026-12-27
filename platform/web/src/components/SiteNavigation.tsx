'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { REPORT_NAV_GROUPS, RESEARCH_LINKS, navigationMatch } from '@/lib/site-nav';
import NavPending, { navigationTarget } from './NavPending';

export default function SiteNavigation({variant}:{variant:'desktop'|'mobile'}) {
  const mobile = variant === 'mobile';
  const navigationId='site-navigation-'+variant;
  // While an in-site navigation runs, the section being opened is the one marked, so the bar never
  // shows the page being left and the page being opened at once.
  const target = useSyncExternalStore(navigationTarget.subscribe, navigationTarget.get, () => null);
  const shownPath = usePathname();
  const pathname = target ?? shownPath;
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        toggle.current?.focus();
      }
    };
    const desktop = window.matchMedia('(min-width: 1024px)');
    const resize = () => {
      if (desktop.matches === mobile) setOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeOnEscape);
    desktop.addEventListener('change', resize);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', closeOnEscape);
      desktop.removeEventListener('change', resize);
    };
  }, [open, mobile]);
  const tools = RESEARCH_LINKS.map(({href, label}) => (
    <Link key={href} href={href} prefetch={false} onClick={() => setOpen(false)}
      aria-current={navigationMatch(pathname, href)}
      className="flex min-h-11 items-center rounded-md px-2 py-1 text-sm text-zinc-700 hover:bg-zinc-100 aria-current:bg-brand-50 aria-current:font-semibold aria-current:text-brand-800 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:aria-current:bg-brand-950 dark:aria-current:text-brand-300">
      {label}<NavPending />
    </Link>
  ));
  return (
    <div ref={container} className="lg:flex lg:items-center lg:gap-1" onBlur={event => {
      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}>
      {mobile && (
      <button
        ref={toggle}
        type="button"
        aria-label={open ? '關閉導覽選單' : '開啟導覽選單'}
        aria-expanded={open}
        aria-controls={navigationId}
        onClick={() => setOpen((value) => !value)}
        className="flex h-10 w-10 items-center justify-center rounded-md text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800 lg:hidden"
      >
        <svg
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d={open ? 'M6 6l12 12M6 18L18 6' : 'M4 6h16M4 12h16M4 18h16'} />
        </svg>
      </button>)}
      {/* Desktop: one row with a thin rule between groups. Mobile menu: one row per group, its label on the left. */}
      <nav
        id={navigationId}
        className={`${open ? 'flex' : 'hidden'} absolute inset-x-0 top-full max-h-[calc(100dvh-4rem)] flex-col gap-3 overflow-y-auto overscroll-contain lg:max-h-none lg:overflow-visible border-b border-zinc-200 bg-white p-3 text-sm shadow-lg dark:border-zinc-800 dark:bg-zinc-950 lg:static lg:flex lg:flex-row lg:items-center lg:gap-0 lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none lg:dark:bg-transparent`}
        aria-label="主要導覽"
      >
        {REPORT_NAV_GROUPS.map((group) => (
          <div
            key={group.label} role="group" aria-label={group.label}
            className="flex flex-col gap-1 lg:flex-row lg:items-center lg:gap-0 lg:border-l lg:border-zinc-200 lg:pl-1 lg:not-first:ml-1 lg:first:border-l-0 lg:first:pl-0 dark:lg:border-zinc-800"
          >
            <p className="px-2 font-medium text-xs leading-5 text-zinc-500 lg:hidden dark:text-zinc-400">{group.label}</p>
            <div className="grid grid-cols-3 gap-1 lg:flex">
              {group.links.map(({ href, short, label }) => {
                return (
                  <Link
                    key={href}
                    href={href}
                    onClick={() => setOpen(false)}
                    aria-current={navigationMatch(pathname, href)}
                    className={`flex min-h-11 items-center justify-center rounded-md bg-zinc-50 px-1 lg:bg-transparent lg:px-1.5 dark:bg-zinc-900 dark:lg:bg-transparent lg:min-h-10 lg:justify-center lg:whitespace-nowrap xl:px-3 transition-colors [-webkit-tap-highlight-color:transparent] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 active:bg-brand-100 has-data-pending:bg-brand-50 has-data-pending:text-brand-800 dark:active:bg-brand-900 dark:has-data-pending:bg-brand-950 dark:has-data-pending:text-brand-300 ${
                      navigationMatch(pathname, href)
                        ? 'bg-brand-50 font-semibold text-brand-800 dark:bg-brand-950 dark:text-brand-300'
                        : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100'
                    }`}
                  >
                    <span title={label}>{short}</span>
                    <NavPending />
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
        {mobile && <div className="border-t border-zinc-200 pt-2 dark:border-zinc-800">
          <p className="px-2 text-xs font-medium leading-5 text-zinc-500 dark:text-zinc-400">研究工具</p>
          <div className="mt-1 grid grid-cols-2 gap-1 sm:grid-cols-3">{tools}</div>
        </div>}
      </nav>
      {!mobile && <div className="relative">
        <button type="button" ref={toggle} aria-expanded={open} aria-controls="research-links"
          className="flex min-h-10 items-center gap-1 whitespace-nowrap rounded-md px-2 text-sm text-zinc-600 hover:bg-zinc-100 aria-expanded:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:aria-expanded:bg-zinc-800"
          onClick={() => setOpen(value => !value)}>
          工具 <span aria-hidden="true">{open ? '▴' : '▾'}</span>
        </button>
        <nav hidden={!open} id="research-links" aria-label="研究工具"
          className="absolute right-0 top-full mt-2 max-h-[calc(100dvh-4rem)] w-56 overflow-auto rounded-lg border border-zinc-200 bg-white p-2 shadow-lg dark:border-zinc-800 dark:bg-zinc-950">
          {tools}
        </nav>
      </div>}
    </div>
  );
}
