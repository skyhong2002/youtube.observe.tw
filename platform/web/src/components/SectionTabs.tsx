import {reportLinkPrefetch} from "@/lib/report-contract";
import Link from 'next/link';
import {LiveReportMenu} from './LiveReportMenu';
import {ExpandableTabs} from './TabRowScroll';

export default function SectionTabs({
  label,
  tabs,
  className = '',
}: {
  label: string;
  tabs: Array<{ href: string; label: string; current?: boolean }>;
  className?: string;
}) {
  if(label==='直播報表') return <LiveReportMenu key={tabs.find(tab=>tab.current)?.href} tabs={tabs}/>;
  return (
    <ExpandableTabs key={tabs.find(tab => tab.current)?.href} label={label} className={className}
      current={tabs.find(tab=>tab.current)?.label}
      compact={tabs.length>3 || tabs.reduce((n,t)=>n+t.label.length,0)>17}>
      {tabs.map((tab,index) => (
        <Link
          key={`${tab.href}-${index}`}
          href={tab.href}
          prefetch={reportLinkPrefetch(tab.href)}
          aria-current={tab.current ? 'page' : undefined}
          className={`flex min-h-10 max-w-full items-center [overflow-wrap:anywhere] rounded-md px-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 ${tab.current ? 'bg-white font-semibold text-brand-800 shadow-sm dark:bg-zinc-700 dark:text-brand-200' : 'text-zinc-600 hover:bg-white/60 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100'}`}
        >
          {tab.label}
        </Link>
      ))}
    </ExpandableTabs>
  );
}
