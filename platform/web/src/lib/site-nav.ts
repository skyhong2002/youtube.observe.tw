/** Original live.php menu scope (nav_index.php 直播排行榜): 社論、政治人物、電視台、新聞、政黨、廣播. */
export const LIVE_NEWS_SCOPE = 'or=1,2,12,13,14,81';
export type NavLink = { href: string; label: string; short: string };
/** Public reports in the original PHP site's menu order (nav_index.php):
 * 關鍵字、頻道標籤列表、直播排行榜、每日主要事件、新聞集團…; newer surfaces follow. */
export const NAV_GROUPS: Array<{ label: string; links: NavLink[] }> = [
  { label: '報表', links: [
    { href: '/keywords', label: '標籤與關鍵字', short: '關鍵字' },
    { href: '/tags', label: '頻道分類', short: '分類' },
    { href: '/live/current?'+LIVE_NEWS_SCOPE, label: '即時直播', short: '直播' },
    { href: '/ai/days', label: 'AI 議題', short: 'AI 議題' },
    { href: '/people', label: '人物動向', short: '人物' },
    { href: '/groups', label: '頻道群組', short: '群組' },
    { href: '/channels', label: '頻道來源', short: '頻道' },
    { href: '/mayor', label: '縣市長選戰聲量', short: '選戰' },
    { href: '/videos', label: '最新影片', short: '影片' },
  ] },
];

// Use task groups on narrow screens without changing the one-row desktop order.
const reports = NAV_GROUPS.flatMap(group => group.links);
const mobileGroups = [
  {label:'追蹤議題', paths:['/ai/days','/people','/mayor']},
  {label:'查找內容', paths:['/videos','/live/current','/keywords']},
  {label:'比較來源', paths:['/channels','/tags','/groups']},
];
export const MOBILE_NAV_GROUPS = mobileGroups.map(({label,paths})=>({
  label, links:paths.flatMap(path=>reports.filter(link=>link.href.split('?')[0]===path)),
}));

/** Public research tools are available even when account services are disabled. */
export const RESEARCH_LINKS = [
  { href: '/boards', label: '我的看板' },
  { href: '/compare/titles', label: '影片標題用語比較' },
  { href: '/vocabulary', label: '共同標籤詞彙' },
  { href: '/about', label: '資料來源與計算方式' },
];

export function navigationMatch(pathname: string, href: string) {
  const base = href.split('?')[0]!;
  if (pathname === base || pathname === base + '/') return 'page';
  if (pathname.startsWith(base + '/') ||
      (base === '/live/current' && pathname.startsWith('/live/')) ||
      (base === '/ai/days' && pathname.startsWith('/ai/'))) return 'location';
  return undefined;
}
