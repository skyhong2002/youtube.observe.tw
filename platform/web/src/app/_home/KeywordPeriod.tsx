import type { HomeKeywordSummary } from '../../../../api/src/contracts';
import { clockTime, dateTime } from '@/lib/format';
import { keywordRangeLabel, type KeywordWindow } from '@/lib/home-presentation';

/** The publication cutoff belongs to the selected window. The home report
 * and the matching job each have separate update times. */
export function KeywordPeriod({summary, window}: {summary: HomeKeywordSummary; window: KeywordWindow}) {
    const end = dateTime(summary.to, true);
    return <>
        <span className="inline-block">影片發布 {keywordRangeLabel(summary, window)}</span>
        {end !== '未記錄' && <> · <span className="inline-block">資料截至 <time dateTime={summary.to}>{end} {clockTime(summary.to)}</time>（台北）</span></>}
    </>;
}
