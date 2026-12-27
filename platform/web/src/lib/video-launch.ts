import {taipeiCalendarDate} from './format';
import {mayorDay as shift} from '../components/mayor-dates';
import type { LaunchPoint, LaunchSample, VideoLaunchData } from '../../../api/src/video-launch-contracts';

export const launchLink = (id: string, days: number) =>
    '/videos/' + encodeURIComponent(id) + '/analytics#launch-' + days;

export const dayLabel = (days: number) => days === 1 ? '隔日' : '+' + days + ' 天';

const two = (n: number) => String(n).padStart(2, '0');
function elapsed(seconds: number, showDays = false) {
    const days = showDays ? Math.floor(seconds / 86400) : 0;
    const prefix = days ? days + ' 天 ' : '';
    return prefix + [Math.floor((seconds - days * 86400) / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(two).join(':');
}

/** These are bounds from the local calendar day, never a measured hour or a rounded age. */
export function possibleAge(sample: LaunchSample) {
    const showDays = sample.minAgeSeconds >= 86400;
    return elapsed(sample.minAgeSeconds, showDays) + ' 至未滿 ' + elapsed(sample.maxAgeSeconds, showDays);
}

/** All launch starts are UTC instants. Keep seconds for the start-time filter and age bounds. */
export function taipeiStart(instant: string) {
    const start = new Date(Date.parse(instant) + 8 * 3600000);
    return Number.isFinite(start.getTime()) ? start.toISOString().slice(0, 19).replace('T', ' ') : '未記錄';
}

export const launchReasons = {
    deleted: '本站將這支影片的紀錄標記為停用或移除，暫不比較。',
    unknown: '無法確認頻道或影片類型，可能缺少片長紀錄。僅列出這支影片的觀測。',
    'missing-start': '缺少可靠的上架或實際開播時間，無法對齊日期。',
    upcoming: '尚未到上架時間，暫無法比較。',
};

export function launchDay(data: VideoLaunchData, point: LaunchPoint, requestedAt?: string) {
    const date=shift(taipeiCalendarDate(data.start),point.days);
    const today=taipeiCalendarDate(requestedAt);
    const state=point.closed?'沒有觀看紀錄':date && today && date>today?'尚未到達':'尚未結束';
    return {date,state};
}

export function verdict(data: VideoLaunchData, point: LaunchPoint, requestedAt?: string) {
    if (data.reason) return launchReasons[data.reason] ?? '暫無法建立同頻道比較，請參考原始觀測。';
    const {date,state}=launchDay(data,point,requestedAt);
    if (!point.closed || !point.target) return (date??'觀測日')+' '+state+(point.closed?'，無法排名。':'，暫不比較。');
    if (point.q1 == null || point.q3 == null) return '對照影片不足 ' + data.minimum + ' 支，僅列出實際觀測。';
    if (point.target.views > point.q3) return '高於頻道常態';
    if (point.target.views < point.q1) return '低於頻道常態';
    return '落在頻道常態區間';
}

/** Zero baseline, at most four whole-number intervals even with a single or zero view. */
export function launchTicks(points: LaunchPoint[]) {
    const peak = Math.max(1, ...points.flatMap(p => [p.q3 ?? 0, p.target?.views ?? 0]));
    const unit = 10 ** Math.floor(Math.log10(peak / 4));
    const step = [1, 2, 2.5, 5, 10].map(n => n * unit).find(n => 4 * n >= peak) ?? peak;
    const wholeStep = Math.ceil(step);
    return Array.from({length: Math.ceil(peak / wholeStep) + 1}, (_, i) => i * wholeStep);
}

/** A calendar day fixes an age interval. Its shift does not measure the actual gap between captures. */
export function ageShift(target: LaunchSample, peer: LaunchSample) {
    const seconds = peer.minAgeSeconds - target.minAgeSeconds;
    return seconds === 0 ? '片齡範圍相同' : '片齡下限比本片' + (seconds > 0 ? '多 ' : '少 ') + elapsed(Math.abs(seconds));
}

function validSample(sample: LaunchSample) {
    return sample && typeof sample.id === 'string' && /^[A-Za-z0-9_-]{1,32}$/.test(sample.id)
        && typeof sample.title === 'string' && typeof sample.date === 'string' && typeof sample.start === 'string'
        && Number.isSafeInteger(sample.views) && sample.views >= 0
        && Number.isSafeInteger(sample.minAgeSeconds) && sample.maxAgeSeconds === sample.minAgeSeconds + 86400;
}

/** Reject partial or wrong-video payloads before rendering this optional client panel. */
export function validLaunch(data: VideoLaunchData, id: string) {
    return data?.id === id && Array.isArray(data.points) && data.points.length === 4
        && (data.start === null || typeof data.start === 'string') && ['short','long','broadcast','unknown'].includes(data.kind)
        && data.points.every((p, i) => p?.days === [1,2,3,7][i] && typeof p.closed === 'boolean'
            && Array.isArray(p.peers) && p.peers.length <= 60 && p.peers.every(validSample)
            && (p.target === null || (validSample(p.target) && p.target.id === id))
            && [p.q1, p.median, p.q3, p.percentile].every(value => value === null || Number.isFinite(value)));
}
