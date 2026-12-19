import {describe, expect, it} from 'vitest';
import {computeLaunch, eligibleLaunchVideo, launchKind, launchStart} from '../src/reports/video-launch-stats.js';
import type {LaunchObservation, LaunchVideo} from '../src/video-launch-contracts.js';

const now = new Date('2026-03-15T12:00:00Z');
const video = (id: string, changes: Partial<LaunchVideo> = {}): LaunchVideo => ({
  id, title: id, channelId: 'UC_Channel', publishedAt: '2026-01-08 18:00:00', duration: 180,
  hasLive: false, actualStart: null, scheduledStart: null, deleted: false, ...changes,
});
const target = video('VideoA', {publishedAt: '2026-01-31 18:00:00'});
const sample = (id: string, views: number, date = '2026-01-09'): LaunchObservation => ({id, views, date});
const targetSample = (views: number) => sample(target.id, views, '2026-02-01');

function comparison(counts: number[], views: number | null) {
  const peers = counts.map((_, index) => video('v' + index));
  const observations = counts.map((count, index) => sample(peers[index].id, count));
  if (views !== null) observations.push(targetSample(views));
  return computeLaunch(target, peers, observations, now, false).points[0];
}

describe('video launch calendar and comparison groups', () => {
  it('distinguishes length classes from broadcasts and leaves unclassifiable lengths unknown', () => {
    for (const duration of [null, -1, 0, 1.1, NaN, Infinity]) expect(launchKind(video('a', {duration}))).toBe('unknown');
    expect(launchKind(video('a', {duration: 1}))).toBe('short');
    expect(launchKind(video('a', {duration: 180}))).toBe('short');
    expect(launchKind(video('a', {duration: 181}))).toBe('long');
    expect(launchKind(video('a', {hasLive: true}))).toBe('broadcast');
    expect(eligibleLaunchVideo({...target, duration: 181}, video('a', {duration: 3600}))).toBe(true);
  });

  it('filters by byte-exact channel and video IDs, publication, start, retirement, length and clock gap', () => {
    const earlier = '2026-01-31 15:00:00';
    const later = '2026-01-08 21:00:00';
    const candidates = [
      video('videoA', {publishedAt: earlier}), video('B', {publishedAt: later}), video('dup'), video('dup'),
      video('C', {publishedAt: '2026-01-08 21:00:01'}), video('D', {publishedAt: '2026-01-08 14:59:59'}),
      video('E', {publishedAt: target.publishedAt}), video('F', {publishedAt: '2026-02-01 18:00:00'}),
      video('G', {channelId: 'uc_channel'}), video('H', {hasLive: true}), video('I', {deleted: true}),
      video('J', {duration: 181}), video('K', {duration: null}), video(target.id), video('invalid/id'),
      video('ambiguous'), video('ambiguous', {publishedAt: earlier}),
    ];
    const observations = candidates.map(v => sample(v.id, 500));
    observations.push(sample('videoA', 700, '2026-02-01'), targetSample(0));
    const result = computeLaunch(target, candidates, observations, now, true);
    expect(result).toMatchObject({kind: 'short', eligible: 2, scanned: candidates.length, truncated: true, minimum: 5});
    expect(result.points[0].peers.map(v => [v.id, v.views])).toEqual([['videoA', 700], ['B', 500]]);
    expect(result.points[0].target?.views).toBe(0);
    expect(eligibleLaunchVideo({...target, publishedAt: '2026-01-31 00:30:00'},
      video('prior', {publishedAt: '2026-01-30 23:30:00'}))).toBe(false);
  });

  it('uses actual start for live and premiere records, even when scheduled for a different day', () => {
    const premiere = {...target, hasLive: true, actualStart: '2026-02-02 00:30:00', scheduledStart: '2026-02-01 23:45:00'};
    const live = video('live', {actualStart: '2026-02-01 01:00:00', duration: null});
    expect(launchStart(premiere)).toBe(premiere.actualStart);
    expect(eligibleLaunchVideo(premiere, {...live, publishedAt: '2026-02-01 00:00:00'})).toBe(false);
    expect(eligibleLaunchVideo(premiere, {...live, actualStart: '2026-02-02 00:30:00'})).toBe(false);
    expect(eligibleLaunchVideo(premiere, {...live, actualStart: '2026-02-03 00:30:00'})).toBe(false);
    const result = computeLaunch(premiere, [live, video('ordinary')], [
      sample(premiere.id, 1, '2026-02-02'), sample(premiere.id, 2, '2026-02-03'), sample(live.id, 10, '2026-02-02'),
    ], now, false);
    expect(result).toMatchObject({kind: 'broadcast', eligible: 1, start: '2026-02-01T16:30:00.000Z'});
    expect(result.points[0].target).toMatchObject({views: 2, date: '2026-02-03', minAgeSeconds: 84600, maxAgeSeconds: 171000});
    expect(result.points[0].peers[0]).toMatchObject({id: 'live', views: 10, minAgeSeconds: 82800});
  });

  it('never substitutes a schedule, discovery time, malformed timestamp or publication for a missing actual start', () => {
    for (const [video, reason] of [
      [{...target, scheduledStart: '2026-03-20 18:00:00'}, 'upcoming'],
      [{...target, scheduledStart: '2026-01-31 18:00:00'}, 'missing-start'],
      [{...target, hasLive: true}, 'missing-start'],
      [{...target, publishedAt: '2026-04-01 00:00:00'}, 'upcoming'],
      [{...target, actualStart: '2026-02-29 18:00:00'}, 'missing-start'],
      [{...target, publishedAt: '0000-00-00 00:00:00'}, 'missing-start'],
      [{...target, publishedAt: '2026-01-30 24:00:00'}, 'missing-start'],
      [{...target, publishedAt: '2026-01-31'}, 'missing-start'],
    ] as const) {
      const result = computeLaunch(video, [], [targetSample(10)], now, false);
      expect(result.reason).toBe(reason);
      expect(result.points.every(p => !p.closed && !p.target)).toBe(true);
    }
  });

  it('preserves raw target for retired, unknown-length or unidentified-channel videos without a comparison', () => {
    for (const [video, reason] of [
      [{...target, duration: null}, 'unknown'], [{...target, deleted: true}, 'deleted'], [{...target, channelId: ''}, 'unknown'],
    ] as const) {
      const result = computeLaunch(video, [target], [targetSample(42)], now, false);
      expect(result).toMatchObject({reason, eligible: 0});
      expect(result.points[0]).toMatchObject({closed: true, target: {views: 42}, peers: [], percentile: null});
    }
  });

  it('changes state at Taipei midnight and never exposes a partial or future day', () => {
    const rows = [targetSample(30), sample(target.id, 99, '2026-02-02')];
    const before = computeLaunch(target, [], rows, new Date('2026-02-01T15:59:59.999Z'), false);
    const after = computeLaunch(target, [], rows, new Date('2026-02-01T16:00:00Z'), false);
    expect(before.points[0]).toMatchObject({closed: false, target: null});
    expect(after.points[0]).toMatchObject({
      days: 1, closed: true, toleranceHours: 3,
      target: {start: '2026-01-31T10:00:00.000Z', date: '2026-02-01', minAgeSeconds: 21600, maxAgeSeconds: 108000, views: 30},
    });
    expect(after.points[1]).toMatchObject({closed: false, target: null});
  });

  it('handles a leap day just before midnight and leaves early gaps unfilled after late discovery', () => {
    const late = video('late', {publishedAt: '2024-02-28 23:59:59'});
    const rows = [
      sample('late', 8, '2024-02-28'), sample('late', 12, '2024-03-01'), sample('late', 20, '2024-03-02'),
      sample('late', 30, '2024-03-06'), sample('late', 999, '2024-03-07'),
    ];
    const {points} = computeLaunch(late, [], rows, now, false);
    expect(points.map(p => [p.days, p.target?.views, p.target?.minAgeSeconds])).toEqual([
      [1, undefined, undefined], [2, 12, 86401], [3, 20, 172801], [7, 30, 518401],
    ]);
    const leap = computeLaunch(late, [], [sample('late', 0, '2024-02-29')], now, false);
    expect(leap.points[0].target).toMatchObject({views: 0, minAgeSeconds: 1, maxAgeSeconds: 86401});
  });

  it('ignores unsafe counts, conflicting duplicate dates, unidentified observations and wrong-case IDs', () => {
    const counts = [NaN, Infinity, -1, 1.1, 2 ** 53];
    const rows = [...counts.map(targetSample), sample('videoA', 42, '2026-02-01'), sample(target.id, 42, '2026-02-30')];
    expect(computeLaunch(target, [], rows, now, false).points[0].target).toBeNull();
    expect(computeLaunch(target, [], [targetSample(5), targetSample(5)], now, false).points[0].target?.views).toBe(5);
    const invalid = [targetSample(5), targetSample(6), targetSample(5)];
    expect(computeLaunch(target, [], invalid, now, false).points[0].target).toBeNull();
  });
});

describe('sample size and tied percentile', () => {
  it('retains evidence under five peers but withholds comparisons, and recomputes coverage per point', () => {
    const peers = Array.from({length: 5}, (_, i) => video('prior' + i));
    const evidence = peers.map((peer, i) => sample(peer.id, i));
    const rows = [...evidence, ...evidence.slice(1).map(s => ({...s, date: '2026-01-10'})), sample(target.id, 5, '2026-02-02')];
    const {points} = computeLaunch(target, peers, rows, now, false);
    expect(points[0]).toMatchObject({q1: 1, median: 2, q3: 3, percentile: null, target: null});
    expect(points[1]).toMatchObject({q1: null, median: null, q3: null, percentile: null, target: {views: 5}});
    expect(points[1].peers).toHaveLength(4);
    expect(points[2].peers).toHaveLength(0);
  });

  it('matches hand calculations for ties, robust quartiles, interpolated ranks, and extremes', () => {
    expect(comparison([10000000, 10, 20, 40, 20], 20)).toMatchObject({q1: 20, median: 20, q3: 40, percentile: 40});
    expect(comparison([0, 0, 0, 0, 0], 0)).toMatchObject({q1: 0, median: 0, q3: 0, percentile: 50});
    const even = [1, 2, 3, 6, 8, Number.MAX_SAFE_INTEGER];
    expect(comparison(even, 0)).toMatchObject({q1: 2.25, median: 4.5, q3: 7.5, percentile: 0});
    expect(comparison([1, 2, 3, 4, 5], Number.MAX_SAFE_INTEGER).percentile).toBe(100);
  });

  it('agrees with an independent inclusive/exclusive empirical CDF midpoint for cohorts of 5–60', () => {
    for (let n = 5; n <= 60; n++) {
      const counts = Array.from({length: n}, (_, i) => (i * 9 + n) % 13);
      const x = n % 14;
      const below = counts.filter(v => v < x).length / n;
      const through = counts.filter(v => v <= x).length / n;
      expect(comparison(counts, x).percentile).toBeCloseTo((below + through) * 50, 10);
    }
  });
});
