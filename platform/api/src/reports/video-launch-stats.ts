import type {
  LaunchKind, LaunchObservation, LaunchPoint, LaunchSample, LaunchVideo, VideoLaunchData,
} from '../video-launch-contracts.js';
import {taipeiDate, taipeiSql} from './normalize.js';

export const LAUNCH_DAYS = [1, 2, 3, 7] as const;
const MINIMUM = 5;
const TOLERANCE_HOURS = 3;
const DAY_SECONDS = 86400;

// The DB uses Taipei DATETIME. Round-trip to reject normalized dates such as February 30.
function wallTime(value: string | null): string | null {
  if (!value || !/^[1-9]\d{3}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)) return null;
  const date = instant(value);
  return Number.isFinite(+date) && taipeiSql(date) === value ? value : null;
}

function instant(time: string) {
  return new Date(time.replace(' ', 'T') + '+08:00');
}

function clockSeconds(time: string) {
  const [hours, minutes, seconds] = time.slice(11).split(':').map(Number);
  return hours * 3600 + minutes * 60 + seconds;
}

export function launchKind(video: LaunchVideo): LaunchKind {
  if (video.hasLive || video.actualStart !== null || video.scheduledStart !== null) return 'broadcast';
  const seconds = video.duration;
  if (seconds === null || !Number.isSafeInteger(seconds) || seconds <= 0) return 'unknown';
  return seconds <= 180 ? 'short' : 'long';
}

/** Taipei wall time for internal date selection. A schedule never establishes a real start. */
export function launchStart(video: LaunchVideo): string | null {
  return wallTime(launchKind(video) === 'broadcast' ? video.actualStart : video.publishedAt);
}

/** Applied before fetching history, and again before statistics so callers cannot enlarge the cohort. */
export function eligibleLaunchVideo(target: LaunchVideo, candidate: LaunchVideo): boolean {
  if (target.id === candidate.id || candidate.deleted || target.deleted ||
      !target.channelId.trim() || target.channelId !== candidate.channelId ||
      !/^[A-Za-z0-9_-]{1,32}$/.test(candidate.id)) return false;
  const kind = launchKind(target);
  if (kind === 'unknown' || kind !== launchKind(candidate)) return false;
  const start = launchStart(target), other = launchStart(candidate);
  if (!start || !other || other >= start || !wallTime(target.publishedAt) ||
      !wallTime(candidate.publishedAt) || candidate.publishedAt >= target.publishedAt) return false;
  // No midnight wrap: 23:30 and 00:30 have very different ages on the following calendar day.
  return Math.abs(clockSeconds(start) - clockSeconds(other)) <= TOLERANCE_HOURS * 3600;
}

function cohort(target: LaunchVideo, candidates: LaunchVideo[]) {
  const videos = new Map<string, LaunchVideo | null>();
  for (const video of candidates) {
    // A duplicate identity may have conflicting metadata. Reject every copy.
    videos.set(video.id, videos.has(video.id) ? null : video);
  }
  return [...videos.values()].filter((v): v is LaunchVideo => v !== null && eligibleLaunchVideo(target, v));
}

function indexViews(observations: LaunchObservation[]) {
  const byVideo = new Map<string, Map<string, number | null>>();
  for (const {id, date, views} of observations) {
    if (!Number.isSafeInteger(views) || views < 0) continue;
    const byDate = byVideo.get(id) ?? new Map<string, number | null>();
    // Conflicting snapshots for the same day have no reliable ordering.
    byDate.set(date, byDate.has(date) && byDate.get(date) !== views ? null : views);
    byVideo.set(id, byDate);
  }
  return byVideo;
}

function daySample(video: LaunchVideo, days: number, today: string, views: ReturnType<typeof indexViews>) {
  const start = launchStart(video);
  if (!start) return {closed: false, sample: null};
  const date = taipeiDate(new Date(+instant(start) + days * DAY_SECONDS * 1000));
  const closed = date < today;
  const count = views.get(video.id)?.get(date);
  if (!closed || count == null) return {closed, sample: null};
  const minAgeSeconds = days * DAY_SECONDS - clockSeconds(start);
  const sample: LaunchSample = {
    id: video.id, title: video.title, start: instant(start).toISOString(), date,
    minAgeSeconds, maxAgeSeconds: minAgeSeconds + DAY_SECONDS, views: count,
  };
  return {closed, sample};
}

function summarize(peers: LaunchSample[], target: LaunchSample | null) {
  const n = peers.length;
  if (n < MINIMUM) return {q1: null, median: null, q3: null, percentile: null};
  const counts = peers.map(peer => peer.views).sort((a, b) => a - b);
  // Linear interpolation at the fractional zero-based index (n - 1) * p.
  const quantile = (p: number) => {
    const index = (n - 1) * p;
    const lower = Math.floor(index);
    return counts[lower] + (counts[Math.ceil(index)] - counts[lower]) * (index - lower);
  };
  const percentile = target === null ? null : 100 * counts.reduce((score, x) =>
    score + (x < target.views ? 1 : x === target.views ? 0.5 : 0), 0) / n;
  return {q1: quantile(0.25), median: quantile(0.5), q3: quantile(0.75), percentile};
}

function unavailable(target: LaunchVideo, start: string | null, now: string): VideoLaunchData['reason'] {
  if (target.deleted) return 'deleted';
  if (!start) {
    const scheduled = wallTime(target.scheduledStart);
    return scheduled && scheduled > now ? 'upcoming' : 'missing-start';
  }
  if (!wallTime(target.publishedAt)) return 'missing-start';
  if (start > now || target.publishedAt > now) return 'upcoming';
  return !target.channelId.trim() || launchKind(target) === 'unknown' ? 'unknown' : null;
}

export function computeLaunch(target: LaunchVideo, candidates: LaunchVideo[], observations: LaunchObservation[],
                              now: Date, truncated: boolean): VideoLaunchData {
  const start = launchStart(target);
  const reason = unavailable(target, start, taipeiSql(now));
  const eligible = reason ? [] : cohort(target, candidates);
  const today = taipeiDate(now), views = indexViews(observations);
  const points = LAUNCH_DAYS.map((days): LaunchPoint => {
    const {closed, sample} = daySample(target, days, today, views);
    const peers: LaunchSample[] = [];
    for (const video of eligible) {
      const peer = daySample(video, days, today, views).sample;
      if (peer) peers.push(peer);
    }
    return {days, closed, toleranceHours: TOLERANCE_HOURS, target: sample, peers, ...summarize(peers, sample)};
  });
  return {
    id: target.id, kind: launchKind(target), start: start ? instant(start).toISOString() : null,
    minimum: MINIMUM, scanned: candidates.length, eligible: eligible.length, truncated, points, reason,
  };
}
