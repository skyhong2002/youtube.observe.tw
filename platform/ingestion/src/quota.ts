import { createHash } from 'node:crypto';
import type { Connection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
export type YoutubeFailure = 'quota-exhausted' | 'quota-budget' | 'quota-comment-budget' | 'quota-key-budget' | 'quota-key-exhausted' | 'quota-daily' | 'quota-window' | 'authentication' | 'rate-limit' | 'transient' | 'invalid-response' | 'request-failed' | 'not-configured';
const YOUTUBE_API_REASONS = ['playlistNotFound', 'playlistItemsNotAccessible', 'videoNotFound', 'backendError', 'internalError', 'forbidden', 'invalidParameter', 'quotaExceeded', 'dailyLimitExceeded', 'rateLimitExceeded'] as const;
export type YoutubeApiReason = typeof YOUTUBE_API_REASONS[number] | 'other';
export class YoutubeError extends Error {
  readonly reason: YoutubeApiReason | null;
  constructor(public readonly code: YoutubeFailure, public readonly status?: number, reason?: unknown) {
    super(`YouTube ${code}${status ? ` (HTTP ${status})` : ''}`); this.name = 'YoutubeError';
    this.reason = reason === undefined || reason === null || reason === '' ? null
      : YOUTUBE_API_REASONS.includes(reason as typeof YOUTUBE_API_REASONS[number]) ? reason as YoutubeApiReason : 'other';
  }
}
/** Only bounded categories leave the provider boundary; never retain messages, URLs or response bodies. */
export function youtubeFailureDetail(error: unknown) {
  if (!(error instanceof YoutubeError)) return { category: 'unknown' as const, status: null, reason: null };
  return { category: error.code, status: Number.isInteger(error.status) && error.status! >= 100 && error.status! <= 599 ? error.status! : null, reason: error.reason };
}
/** Per-resource rejections must not pin the head of a channel/comment queue. */
export function isYoutubeItemFailure(error: unknown): boolean {
  return error instanceof YoutubeError && (error.code === 'invalid-response' || (error.code === 'request-failed' && (error.status === undefined || [400,403,404,410].includes(error.status))));
}
/** `units` defaults to 1 (a list call); a write such as playlistItems.delete costs 50. */
/**
 * `keySlot` (from youtubeKeySlot) additionally charges that API key's own daily row when the ledger has a per-key budget;
 * a full or Google-exhausted key row rejects with quota-key-budget / quota-key-exhausted so the client can try the next key.
 */
export interface QuotaLedger { precharge(timeoutMs: number, units?: number, keySlot?: string): Promise<string>; markDailyExhausted(date: string): Promise<void>; markKeyExhausted?(date: string, keySlot: string): Promise<void>; keyUsage?(keySlots: string[]): Promise<Map<string, KeyUsage>> }
/** Today's charged units on one key row; `exhausted` once Google refused the key for the Pacific day. */
export interface KeyUsage { used: number; exhausted: boolean }
const SHARED = 'youtube_data_api_v3', COMMENTS = 'youtube_data_api_v3_comments';
/** Stable non-secret ledger identity of one API key (each key is its own Google Cloud project quota). */
export function youtubeKeySlot(key: string): string { return `${SHARED}:key:${createHash('sha256').update(key.trim()).digest('hex').slice(0, 12)}`; }
const KEY_SLOT = /^youtube_data_api_v3:key:[0-9a-f]{12}$/;
export function pacificDate(at: Date): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(at);
  const part = (name: string) => parts.find(p => p.type === name)!.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}
/** Share of the Pacific quota day elapsed at `at`, 0–1 (clock time; a 23/25-hour DST day is off by at most an hour). */
export function pacificDayFraction(at: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(at);
  const part = (name: string) => Number(parts.find(p => p.type === name)!.value);
  return Math.min(1, Math.max(0, (part('hour') * 3600 + part('minute') * 60 + part('second')) / 86400));
}
/** Share of the daily budget spare-quota backfill never touches, for spikes after it has run. */
export const SPARE_RESERVE = 0.15;
export function assertQuotaWindow(at: Date, timeoutMs: number, expectedDate?: string): string {
  const date = pacificDate(at);
  if ((expectedDate && date !== expectedDate) || pacificDate(new Date(at.getTime() + timeoutMs + 1000)) !== date) throw new YoutubeError('quota-window');
  return date;
}
/** Precharge every real network attempt. Never settle/release Laravel's outstanding reservations. */
export class MysqlQuotaLedger implements QuotaLedger {
  constructor(private readonly db: Connection, private readonly budget: number, private readonly now: () => Date = () => new Date(), private readonly commentBudget?: number, private readonly keyBudget?: number) {
    if (!Number.isSafeInteger(budget) || budget < 1) throw new YoutubeError('quota-budget');
    if (commentBudget !== undefined && (!Number.isSafeInteger(commentBudget) || commentBudget < 1 || commentBudget > budget)) throw new YoutubeError('quota-comment-budget');
    if (keyBudget !== undefined && (!Number.isSafeInteger(keyBudget) || keyBudget < 1 || keyBudget > budget)) throw new YoutubeError('quota-key-budget');
  }
  async precharge(timeoutMs: number, units = 1, keySlot?: string): Promise<string> {
    if (!Number.isSafeInteger(units) || units < 1 || units > 100) throw new YoutubeError('quota-budget');
    if (keySlot !== undefined && !KEY_SLOT.test(keySlot)) throw new YoutubeError('quota-key-budget');
    const date = assertQuotaWindow(this.now(), timeoutMs);
    // Shared row first: it alone carries the all-keys Google breaker. Comment and per-key rows are sub-budgets
    // charged in the same statement, so a rejected sub-budget never consumes shared capacity.
    const rows: { provider: string; budget: number; breaker: boolean }[] = [{ provider: SHARED, budget: this.budget, breaker: true }];
    if (this.commentBudget !== undefined) rows.push({ provider: COMMENTS, budget: this.commentBudget, breaker: false });
    if (this.keyBudget !== undefined && keySlot !== undefined) rows.push({ provider: keySlot, budget: this.keyBudget, breaker: true });
    for (const row of rows) await this.db.execute('INSERT INTO ingestion_youtube_quota_daily (provider, quota_date, consumed_units, reserved_units, created_at, updated_at) VALUES (?, ?, 0, 0, UTC_TIMESTAMP(), UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE provider = provider', [row.provider, date]);
    const alias = rows.map((_, i) => `r${i}`);
    const sql = `UPDATE ingestion_youtube_quota_daily r0${alias.slice(1).map(a => ` JOIN ingestion_youtube_quota_daily ${a} ON ${a}.quota_date=r0.quota_date`).join('')}
      SET ${alias.map(a => `${a}.consumed_units=${a}.consumed_units+?,${a}.updated_at=UTC_TIMESTAMP()`).join(',')}
      WHERE r0.quota_date=? AND ${rows.map((row, i) => `r${i}.provider=? AND r${i}.consumed_units+r${i}.reserved_units+?<=?${row.breaker ? ` AND r${i}.google_exhausted_at IS NULL` : ''}`).join(' AND ')}`;
    const [result] = await this.db.execute<ResultSetHeader>(sql, [...rows.map(() => units), date, ...rows.flatMap(row => [row.provider, units, row.budget])]);
    if (result.affectedRows !== rows.length) {
      const [found] = await this.db.query<RowDataPacket[]>('SELECT provider,google_exhausted_at,consumed_units,reserved_units FROM ingestion_youtube_quota_daily WHERE quota_date=? AND provider IN (?)', [date, rows.map(row => row.provider)]);
      const state = (provider: string) => found.find(row => row.provider === provider);
      const over = (provider: string, budget: number) => { const row = state(provider); return !row || Number(row.consumed_units) + Number(row.reserved_units) + units > budget; };
      if (state(SHARED)?.google_exhausted_at) throw new YoutubeError('quota-exhausted');
      if (over(SHARED, this.budget)) throw new YoutubeError('quota-budget');
      const key = rows.find(row => row.provider === keySlot);
      if (key && state(key.provider)?.google_exhausted_at) throw new YoutubeError('quota-key-exhausted');
      if (key && over(key.provider, key.budget)) throw new YoutubeError('quota-key-budget');
      throw new YoutubeError(this.commentBudget !== undefined ? 'quota-comment-budget' : 'quota-budget');
    }
    assertQuotaWindow(this.now(), timeoutMs, date);
    return date;
  }
  async markDailyExhausted(date: string): Promise<void> {
    await this.db.execute('UPDATE ingestion_youtube_quota_daily SET google_exhausted_at = UTC_TIMESTAMP(), google_exhausted_units = consumed_units + reserved_units, updated_at = UTC_TIMESTAMP() WHERE provider = ? AND quota_date = ? AND google_exhausted_at IS NULL', [SHARED, date]);
  }
  /** Per-key usage for the current Pacific day, so callers can spread requests evenly. Empty without a per-key budget. */
  async keyUsage(keySlots: string[]): Promise<Map<string, KeyUsage>> {
    const slots = keySlots.filter(slot => KEY_SLOT.test(slot)), usage = new Map<string, KeyUsage>();
    if (this.keyBudget === undefined || !slots.length) return usage;
    const [rows] = await this.db.query<RowDataPacket[]>('SELECT provider,consumed_units,reserved_units,google_exhausted_at FROM ingestion_youtube_quota_daily WHERE quota_date=? AND provider IN (?)', [pacificDate(this.now()), slots]);
    for (const row of rows) usage.set(String(row.provider), { used: Number(row.consumed_units) + Number(row.reserved_units), exhausted: Boolean(row.google_exhausted_at) });
    return usage;
  }
  /**
   * Units the shared budget is ahead of an even pace through the Pacific day, keeping `reserve` of the budget unspent:
   * pace = budget × (1 − reserve) × elapsed fraction of the day. Scheduled jobs that run above pace (live spikes)
   * leave nothing spare, so backfill only borrows what they are not using. Zero once Google refused the day.
   */
  async spareUnits(reserve = SPARE_RESERVE): Promise<number> {
    const at = this.now();
    const [rows] = await this.db.query<RowDataPacket[]>('SELECT consumed_units,reserved_units,google_exhausted_at FROM ingestion_youtube_quota_daily WHERE provider=? AND quota_date=?', [SHARED, pacificDate(at)]);
    const row = rows[0];
    if (row?.google_exhausted_at) return 0;
    const used = row ? Number(row.consumed_units) + Number(row.reserved_units) : 0;
    return Math.max(0, Math.floor(this.budget * (1 - reserve) * pacificDayFraction(at)) - used);
  }
  /** Google said this key's project is out for the Pacific day: later precharges skip the key instead of spending a unit to learn it again. */
  async markKeyExhausted(date: string, keySlot: string): Promise<void> {
    if (this.keyBudget === undefined || !KEY_SLOT.test(keySlot)) return;
    await this.db.execute('UPDATE ingestion_youtube_quota_daily SET google_exhausted_at = UTC_TIMESTAMP(), google_exhausted_units = consumed_units + reserved_units, updated_at = UTC_TIMESTAMP() WHERE provider = ? AND quota_date = ? AND google_exhausted_at IS NULL', [keySlot, date]);
  }
}
