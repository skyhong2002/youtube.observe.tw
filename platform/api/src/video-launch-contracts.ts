// Input timestamps are Taipei SQL wall times. Output starts are UTC ISO instants, dates are Taipei calendar days.
export interface LaunchVideo {
  id:string; title:string; channelId:string; publishedAt:string;
  duration:number|null; hasLive:boolean;
  actualStart:string|null; scheduledStart:string|null; deleted:boolean;
}
export interface LaunchObservation {id:string; date:string; views:number}
export type LaunchKind = 'short'|'long'|'broadcast'|'unknown';
export interface LaunchSample {
  id:string; title:string; start:string; date:string; minAgeSeconds:number; maxAgeSeconds:number; views:number;
}
export interface LaunchPoint {
  days:number; closed:boolean; toleranceHours:number; target:LaunchSample|null; peers:LaunchSample[];
  q1:number|null; median:number|null; q3:number|null; percentile:number|null;
}
export interface VideoLaunchData {
  id:string; kind:LaunchKind; start:string|null; minimum:number; scanned:number;
  eligible:number; truncated:boolean; points:LaunchPoint[];
  reason:'deleted'|'unknown'|'missing-start'|'upcoming'|null;
}
