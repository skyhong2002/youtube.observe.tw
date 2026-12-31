import type { TrendStore } from '../trend-store.js';
import type { TrendWindow } from '../../../shared/keyword-trends.js';

export function trendAnalysis(store: TrendStore | undefined, w: TrendWindow, term: string, metric: string) {
    if (!store) return;
    const empty = { ...w, revision: 0, sources: [], unknownTerm: false };
    if (Date.parse(w.to) - Date.parse(w.from) > (w.window===undefined?30:89) * 86400000 || w.from < '2005-01-01') return { analysis: empty };
    const { analysis, groups } = store.read(w, term, metric);
    if (!analysis.revision) return { analysis };
    const updatedAt = new Date(analysis.revision).toISOString();
    const sources = groups.map((g) => ({
        days: new Map([...g.days].map(([day, value]) => [day, new Map([[term, value]])])),
        unknownViews: g.unknownViews,
    }));
    const notes = [
        '本次分析使用 tag.observe.tw 發布的詞彙比對 YouTube 資料，無來源觀測的日期留白。今日僅計至分析時間。',
        ...analysis.sources.map((s) => `詞彙版本 ${s.version}（${s.coverage}），比對規則 ${s.rule}。`),
        ...(analysis.unknownTerm ? ['部分或全部日期的詞彙表未收錄此詞，這些日期無法計算。'] : []),
    ];
    return { analysis, sources, updatedAt, notes };
}
