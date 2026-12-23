import { CHANNEL_SORTS, type ChannelRanking } from '../../../shared/channel-ranking';
import type { Search } from './api';
import { count, first } from './format';

const videoSorts = [
    ['publishedAt', '最新發布'], ['viewCount', '觀看數'], ['likeCount', '喜歡數'], ['commentCount', '留言數'],
] as const;
export { videoSorts };

/** Describe submitted conditions even when the corresponding controls are
 * collapsed. Exact ranking windows must never be rounded to calendar days. */
export function listConditions(search: Search, ranking?: ChannelRanking, path='/videos') {
    const conditions: string[] = [];
    const sort = ranking
        ? CHANNEL_SORTS.find(([key]) => key === ranking.column)
        : videoSorts.find(([key]) => key === first(search.column));
    if (sort && (ranking || sort[0] !== 'publishedAt')) conditions.push('依' + sort[1] + '排序');
    if (ranking) {
        if (ranking.min !== null) conditions.push((ranking.minMetric === 'views' ? '累計觀看' : '訂閱人數') + '至少 ' + count(ranking.min));
    } else {
        const from = first(search.from), to = first(search.to);
        if (first(search.since) && first(search.until)) conditions.push('排行精確時間窗');
        else {
            if (from || to) conditions.push((from || '不限起日') + ' 至 ' + (to || '不限迄日') + '（台北時間）');
            if (first(search.hours)) conditions.push('最近 ' + first(search.hours) + ' 小時');
            if (path.startsWith('/keywords/') && first(search.days)) conditions.push('往前 ' + first(search.days) + ' 天');
        }
        if (first(search.min)) conditions.push('觀看至少 ' + count(Number(first(search.min))));
        const channel = path.match(/^\/channels\/(\d+)\/videos$/)?.[1] ?? first(search.channelId);
        if (channel) conditions.push('指定頻道 #' + channel);
    }
    const channels = first(search.channelIds);
    if (!ranking && channels) conditions.push('限定頻道 #' + channels.replaceAll(',', '、#'));
    return conditions;
}
