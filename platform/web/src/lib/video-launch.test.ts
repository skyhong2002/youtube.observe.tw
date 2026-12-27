import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { LaunchPoint, LaunchSample, VideoLaunchData } from '../../../api/src/video-launch-contracts';
import { VideoLaunch } from '../components/VideoLaunch';
import { ageShift, validLaunch, launchLink, launchTicks, possibleAge, taipeiStart, verdict } from './video-launch';

const start = '2026-11-30T15:59:57.000Z';
const target: LaunchSample = {
    id: 'MiXeD_ab-01', title: '合成影片', start, date: '2026-12-01', minAgeSeconds: 3, maxAgeSeconds: 86403, views: 30,
};
const peers = [10, 20, 30, 40, 50].map((views, i) => ({
    ...target, start: '2026-11-20T15:59:57.000Z', date: '2026-11-21', id: 'PeEr_' + i + 'Qw-J8', title: '<script>樣本</script>', views,
}));
const point: LaunchPoint = {days: 1, closed: true, toleranceHours: 3, target, peers, q1: 20, median: 30, q3: 40, percentile: 50};
const missing: LaunchPoint = { ...point, days: 2, peers: [], target: null, q1: null, median: null, q3: null, percentile: null };
const data: VideoLaunchData = {
    id: target.id, kind: 'long', start, minimum: 5, scanned: 8, eligible: 5, truncated: true,
    points: [point, missing, {...missing, days: 3, target: {...target, views: 65, date: '2026-12-03', minAgeSeconds: 172803, maxAgeSeconds: 259203}},
        {...missing, days: 7, closed: false}], reason: null,
};
const render = (value: VideoLaunchData) => renderToStaticMarkup(createElement(VideoLaunch, {data: value}));

test('launch comparison keeps exact-case peer links, Taipei boundaries, missing days and an equivalent table', () => {
    const html = render(data);
    for (const label of ['落在頻道常態區間', '3 分鐘', '百分等級 50.0', '常態區間', '20 ～ 40', '中位數', '對照支數',
        '2026-11-30 23:59:57', '00:00:03 至未滿 24:00:03', '無觀測', '尚未結束', '僅比較部分歷史影片', '無法得知滿 24 小時'])
        assert.ok(html.includes(label), label);
    assert.match(html, /href="\/videos\/PeEr_0Qw-J8\/analytics#launch-1"/);
    assert.match(html, /&lt;script&gt;樣本/);
    assert.doesNotMatch(html, /<script|NaN|Infinity/);
    assert.match(html, /<details><summary[^>]*>查看隔日對照影片（5 支）/);
    assert.match(html, /<table[\s\S]+2026-12-03/);
    assert.equal(html.match(/aria-current="time"/g)?.length, 1);
    for (const d of [1, 2, 3, 7]) {
        assert.ok(html.includes('id="launch-' + d + '"'));
        assert.ok(html.includes('href="#launch-' + d + '"'));
    }
    // Two observed values on opposite sides of a gap, with no line between them.
    assert.equal(html.match(/<circle /g)?.length, 2);
    assert.doesNotMatch(html, /stroke="var\(--accent\)" stroke-width="2"/);
});

test('partial observations and zero stay visible without inventing a ranking or trend', () => {
    const sparse = {...missing, days: 1, target: {...target, views: 0}, peers: peers.slice(0, 4)};
    const html = render({...data, points: [sparse]});
    assert.match(html, /不足 5 支/);
    assert.match(html, />0<span[^>]*>次/);
    assert.match(html, /對照影片（4 支）/);
    assert.doesNotMatch(html, /<figure|高於頻道常態|低於頻道常態|百分等級 0/);
    assert.match(verdict(data, {...point, target: null, percentile: null}), /沒有觀看紀錄/);
    assert.match(verdict(data, {...missing, closed: false}), /尚未結束/);
});

test('quartile endpoints are typical, both tails are distinguished and time bounds never wrap', () => {
    for (const views of [20, 40]) assert.equal(verdict(data, {...point, target: {...target, views}}), '落在頻道常態區間');
    assert.equal(verdict(data, {...point, target: {...target, views: 41}}), '高於頻道常態');
    assert.equal(verdict(data, {...point, target: {...target, views: 19}}), '低於頻道常態');
    assert.equal(possibleAge({...target, minAgeSeconds: 144003, maxAgeSeconds: 230403}), '1 天 16:00:03 至未滿 2 天 16:00:03');
    assert.equal(taipeiStart('2026-12-31T16:00:00.000Z'), '2027-01-01 00:00:00');
    assert.equal(launchLink('aBc_De-Fgh1', 7), '/videos/aBc_De-Fgh1/analytics#launch-7');
});

test('unavailable live starts and ineligible videos explain their limits', () => {
    const html = render({...data, kind: 'broadcast', reason: 'missing-start', start: null, points: [missing]});
    assert.match(html, /直播／首播/);
    assert.match(html, /實際開播時間/);
    assert.doesNotMatch(html, /<figure|<table|<nav/);
    assert.match(verdict({...data, reason: 'upcoming'}, missing), /尚未到/);
    assert.match(verdict({...data, reason: 'deleted'}, missing), /停用或移除/);
    assert.match(verdict({...data, reason: 'unknown'}, missing), /無法確認/);
});

test('chart ticks include zero, extreme targets and higher peer quartiles without duplicate labels', () => {
    for (const views of [0, 1, 2, 12, 85, 1_000, 101_235, 40_000_000_000, Number.MAX_SAFE_INTEGER]) {
        const ticks = launchTicks([{...missing, target: {...target, views}}]);
        assert.equal(ticks[0], 0);
        assert.ok(ticks.at(-1)! >= views);
        assert.ok(ticks.every(Number.isInteger) && ticks.length >= 2 && ticks.length <= 5);
        assert.equal(new Set(ticks).size, ticks.length);
    }
    assert.ok(launchTicks([{...point, target: null}]).at(-1)! >= 40);
});

test('age difference compares calendar interval bounds only', () => {
    assert.equal(ageShift(target, target), '片齡範圍相同');
    assert.equal(ageShift(target, {...target, minAgeSeconds: 3604}), '片齡下限比本片多 01:00:01');
    assert.equal(ageShift(target, {...target, minAgeSeconds: 1}), '片齡下限比本片少 00:00:02');
});

test('incomplete comparison and mismatched cache responses are not rendered', () => {
    assert.ok(validLaunch(data, target.id));
    assert.ok(!validLaunch(data, target.id.toLowerCase()));
    assert.ok(!validLaunch({...data,points:[]}, target.id));
    for (const patch of [{target:peers[0]}, {peers:[null]}, {percentile:'NaN'}, {days:2}, {target:{...target,views:-1}}]) {
        const points = [{...point, ...patch} as LaunchPoint, ...data.points.slice(1)];
        assert.ok(!validLaunch({...data, points}, target.id));
    }
});

test('calendar estimates and sample bias remain clear for sparse or fractional results', () => {
    const html = render({...data, points: [{...point, q1: 20.25}]});
    assert.match(html, /成長慢的影片較少被採到，常態區間可能偏高/);
    assert.match(html, /小數來自線性內插/);
    assert.match(html, /跨午夜的批次/);
    assert.match(html, /時間均為台北時間/);
    const unknown = render({...data, reason: 'unknown', points: [missing]});
    assert.equal(unknown.match(/2026-12-02 沒有觀看紀錄/g)?.length, 1);
    assert.match(verdict({...data, reason:'future-reason' as VideoLaunchData['reason']}, missing), /暫無法/);
    assert.equal(possibleAge({...target, minAgeSeconds:540000, maxAgeSeconds:626400}), '6 天 06:00:00 至未滿 7 天 06:00:00');
});

test('launch gaps distinguish upcoming, open and closed Taipei days at midnight',()=>{
    const midnight={...data,start:'2026-12-30T16:00:00.000Z'};
    const open={...point,closed:false,target:null};
    assert.match(verdict(midnight,open,'2026-12-31T15:59:59Z'),/2027-01-01 尚未到達/);
    assert.match(verdict(midnight,open,'2026-12-31T16:00:00Z'),/2027-01-01 尚未結束/);
    assert.match(verdict(midnight,{...open,closed:true}),/2027-01-01 沒有觀看紀錄/);
});
