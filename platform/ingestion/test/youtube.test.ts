import { it, expect, vi } from 'vitest';
import { YoutubeDataApiClient, durationToSeconds, rfc3339, unsigned } from '../src/youtube.js';
import { assertQuotaWindow, pacificDate } from '../src/quota.js';
const now = () => new Date('2026-10-12T02:00:00Z');
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
function client(...responses: (Response | Error)[]) {
  const fetcher = vi.fn(); responses.forEach(r => r instanceof Error ? fetcher.mockRejectedValueOnce(r) : fetcher.mockResolvedValueOnce(r));
  const ledger = { precharge: vi.fn().mockResolvedValue('2026-10-11'), markDailyExhausted: vi.fn() };
  const audit = vi.fn(); const api = new YoutubeDataApiClient({ keys: ['unit-key-a', 'unit-key-b'], ledger, fetcher, now, sleep: async () => {}, audit });
  return { api, ledger, fetcher, audit };
}
it('precharges every transient retry and key fallback, while omitting secrets from telemetry', async () => {
  const { api, ledger, audit } = client(new Error('connection failed unit-key-a'), response({ error: { errors: [{ reason: 'keyExpired' }] } }, 403), response({ items: [{ id: 'Abc12345678', statistics: { viewCount: '12' } }] }));
  expect((await api.videoStatistics(['Abc12345678'])).get('Abc12345678')?.viewCount).toBe(12);
  expect(ledger.precharge).toHaveBeenCalledTimes(3); expect(audit).toHaveBeenCalledTimes(3);
  expect(JSON.stringify(audit.mock.calls)).not.toContain('unit-key'); expect(ledger.markDailyExhausted).not.toHaveBeenCalled();
});
it('only daily exhaustion of every key trips the shared Pacific-day breaker', async () => {
  const daily = () => response({ error: { errors: [{ reason: 'quotaExceeded' }] } }, 403);
  const all = client(daily(), daily()); await expect(all.api.channelPresence(['UCtest'])).rejects.toMatchObject({ code: 'quota-daily' }); expect(all.ledger.markDailyExhausted).toHaveBeenCalledWith('2026-10-11');
  const rate = client(daily(), response({ error: { errors: [{ reason: 'rateLimitExceeded' }] } }, 429));
  await expect(rate.api.channelPresence(['UCtest'])).rejects.toMatchObject({ code: 'rate-limit' }); expect(rate.ledger.markDailyExhausted).not.toHaveBeenCalled();
  const auth = client(daily(), response({ error: { errors: [{ reason: 'keyInvalid' }], message: 'bad unit-key-b' } }, 400));
  await expect(auth.api.channelPresence(['UCtest'])).rejects.toThrow('authentication'); expect(auth.ledger.markDailyExhausted).not.toHaveBeenCalled();
});
it('fails before network when quota is denied or too near Pacific midnight', async () => {
  const fetcher = vi.fn(), ledger = { precharge: vi.fn().mockRejectedValue(new Error('denied')), markDailyExhausted: vi.fn() };
  const api = new YoutubeDataApiClient({ keys: ['unit-key'], ledger, fetcher, now });
  await expect(api.videoStatistics(['Abc12345678'])).rejects.toThrow('denied'); expect(fetcher).not.toHaveBeenCalled();
  expect(() => assertQuotaWindow(new Date('2026-10-12T06:59:50Z'), 15000)).toThrow('quota-window');
  expect(pacificDate(new Date('2026-01-01T07:59:59Z'))).toBe('2025-12-31');
  expect(pacificDate(new Date('2026-07-01T07:00:00Z'))).toBe('2026-07-01');
  expect(() => assertQuotaWindow(new Date('2026-10-12T07:00:00Z'), 15000, '2026-10-11')).toThrow('quota-window');
});
it('keeps omitted counts unknown and rejects malformed counts without conflating case-sensitive ids', async () => {
  const { api } = client(response({ items: [{ id: 'Abc12345678', statistics: { viewCount: '123', commentCount: '0' } }, { id: 'abc12345678', statistics: { viewCount: '-1' } }] }));
  const result = await api.videoStatistics(['Abc12345678', 'abc12345678']);
  expect(result.get('Abc12345678')).toEqual({ viewCount: 123, likeCount: null, dislikeCount: 0, favoriteCount: null, commentCount: 0 }); expect(result.has('abc12345678')).toBe(false);
  expect(unsigned('9007199254740992')).toBeNull(); expect(unsigned(true)).toBeNull();
});
it('honors hidden subscribers without replacing them by zero and presence rejects malformed retirement evidence', async () => {
  const { api } = client(response({ items: [{ id: 'UCtest', statistics: { viewCount: '20', videoCount: '2', hiddenSubscriberCount: true } }] }));
  expect((await api.channelStatistics(['UCtest'])).get('UCtest')?.subscriberCount).toBeNull();
  await expect(client(response({ items: [null] })).api.channelPresence(['UCtest'])).rejects.toMatchObject({ code: 'invalid-response' });
});
it('channel statistics carry the current name and yt3 avatar, dropping malformed snippet fields without losing counts', async () => {
  const statistics = { viewCount: '20', videoCount: '2', subscriberCount: '5' };
  const { api } = client(response({ items: [
    { id: 'UCrenamed', snippet: { title: ' 沈伯洋Puma ', thumbnails: { default: { url: 'https://yt3.ggpht.com/abc=s88-c-k' } } }, statistics },
    { id: 'UCforeign', snippet: { title: '', thumbnails: { default: { url: 'https://evil.example/a.png' } } }, statistics },
    { id: 'UCbare', statistics },
  ] }));
  const result = await api.channelStatistics(['UCrenamed', 'UCforeign', 'UCbare']);
  expect(result.get('UCrenamed')).toMatchObject({ viewCount: 20, title: '沈伯洋Puma', thumbnail: 'https://yt3.ggpht.com/abc=s88-c-k' });
  for (const id of ['UCforeign', 'UCbare']) { expect(result.get(id)).toMatchObject({ viewCount: 20 }); expect(result.get(id)).not.toHaveProperty('title'); expect(result.get(id)).not.toHaveProperty('thumbnail'); }
});
it('distinguishes malformed live details from a genuinely absent/non-live API item', async () => {
  const { api } = client(response({ items: [{ id: 'Abc12345678', liveStreamingDetails: { concurrentViewers: '-1' } }, { id: 'abc12345678' }] }));
  const result = await api.videoLiveStreamingDetails(['Abc12345678', 'abc12345678', 'Missing1234']);
  expect(result.has('Abc12345678')).toBe(true); expect(result.get('Abc12345678')).toBeNull(); expect(result.has('abc12345678')).toBe(false); expect(result.has('Missing1234')).toBe(false);
  await expect(client(response({ items: [null] })).api.videoLiveStreamingDetails(['Abc12345678'])).rejects.toMatchObject({ code: 'invalid-response' });
});
it('validates paginated playlist metadata and preserves continuation', async () => {
  const item = { id: 'playlist-item', snippet: { resourceId: { videoId: 'Abc12345678' }, publishedAt: '2026-10-11T01:00:00Z', channelId: 'UCtest', title: '台灣', description: '', thumbnails: { default: { url: 'https://i.ytimg.com/a.jpg' } }, channelTitle: '新聞', playlistId: 'UUtest', position: 0 } };
  const { api, fetcher } = client(response({ items: [item], nextPageToken: 'next' }));
  expect((await api.playlistItemsPage('UUtest', 'first', 50)).nextPageToken).toBe('next'); expect(new URL(fetcher.mock.calls[0]![0]).searchParams.get('pageToken')).toBe('first');
  await expect(client(response({ items: [{ ...item, snippet: { ...item.snippet, description: undefined } }] })).api.playlistItemsPage('UUtest')).rejects.toMatchObject({ code: 'invalid-response' });
});
it('supports duration and both comment APIs, rejecting impossible timestamps', async () => {
  expect(durationToSeconds('P1DT2H3M4S')).toBe(93784); expect(() => durationToSeconds('P')).toThrow(); expect(rfc3339('2026-02-31T00:00:00Z')).toBe(false);
  const { api } = client(response({ items: [{ id: 'Abc12345678', contentDetails: { duration: 'PT20S', caption: 'true' } }] }), response({ items: [{ id: 'thread' }], nextPageToken: 'more' }), response({ items: [{ id: 'reply' }] }));
  expect((await api.videoContentDetails(['Abc12345678'])).get('Abc12345678')?.durationSeconds).toBe(20);
  expect((await api.commentThreads('Abc12345678')).nextPageToken).toBe('more'); expect((await api.comments('parent')).items[0]?.id).toBe('reply');
});
it('requires a bounded total attempt cap, deduplicates keys and never exposes upstream error strings', async () => {
  const { api, ledger } = client(response({ error: { message: 'unit-key-a https://secret.example/?key=unit-key-b' } }, 404));
  await expect(api.videoStatistics(['Abc12345678'])).rejects.toThrow('YouTube request-failed (HTTP 404)'); expect(ledger.precharge).toHaveBeenCalledTimes(1);
  expect(() => new YoutubeDataApiClient({ keys: [], ledger, maxAttempts: NaN })).toThrow();
});
it('retries interrupted successful response bodies with another precharge and audits malformed JSON', async () => {
  const interrupted = new Response(new ReadableStream({ start(controller) { controller.error(new Error('socket interrupted')); } }));
  const { api, ledger, audit } = client(interrupted, response({ items: [{ id: 'UCtest' }] }));
  expect(await api.channelPresence(['UCtest'])).toEqual(['UCtest']); expect(ledger.precharge).toHaveBeenCalledTimes(2); expect(audit.mock.calls[0]?.[0]?.failure).toBe('transient');
  const malformed = client(response({})); await expect(malformed.api.channelPresence(['UCtest'])).rejects.toThrow('invalid-response'); expect(malformed.audit).toHaveBeenCalledWith(expect.objectContaining({ failure: 'invalid-response', units: 1 }));
});
it('isolates a malformed duration and retains valid videos in the same batch', async () => {
  const { api } = client(response({ items: [{ id: 'Abc12345678', contentDetails: { duration: '' } }, { id: 'abc12345678', contentDetails: { duration: 'PT10S' } }] }));
  const results = await api.videoContentDetails(['Abc12345678', 'abc12345678']); expect(results.has('Abc12345678')).toBe(false); expect(results.get('abc12345678')?.durationSeconds).toBe(10);
});
it('retains a conservative precharge if the clock crosses the safe window before dispatch, with no HTTP call', async () => {
  const ledger = { precharge: vi.fn().mockResolvedValue('2026-10-11'), markDailyExhausted: vi.fn() }, fetcher = vi.fn();
  const api = new YoutubeDataApiClient({ keys: ['fake-key'], ledger, fetcher, now: () => new Date('2026-10-12T07:00:00Z') });
  await expect(api.channelPresence(['UCtest'])).rejects.toMatchObject({ code: 'quota-window' }); expect(ledger.precharge).toHaveBeenCalledOnce(); expect(fetcher).not.toHaveBeenCalled();
});
it('pins a run to its first Pacific quota day and stops before another charge after midnight', async () => {
  let time = new Date('2026-10-12T02:00:00Z');
  const fetcher = vi.fn().mockImplementation(async () => response({ items: [{ id: 'UCtest' }] }));
  const ledger = { precharge: vi.fn().mockResolvedValue('2026-10-11'), markDailyExhausted: vi.fn() };
  const api = new YoutubeDataApiClient({ keys: ['fake-key'], ledger, fetcher, now: () => time });
  await api.channelPresence(['UCtest']);
  time = new Date('2026-10-12T20:00:00Z');
  await expect(api.channelPresence(['UCtest'])).rejects.toMatchObject({ code: 'quota-window' });
  expect(ledger.precharge).toHaveBeenCalledTimes(1); expect(fetcher).toHaveBeenCalledTimes(1);
});
it('a failed durable breaker write preserves quota-daily and prevents another request on the exhausted client',async()=>{
  let calls=0;
  const api=new YoutubeDataApiClient({keys:['fake'],ledger:{precharge:async()=>'2026-10-11',markDailyExhausted:async()=>{throw new Error('database unavailable');}},now:()=>new Date('2026-10-12T02:00:00Z'),fetcher:async()=>{calls++;return new Response(JSON.stringify({error:{errors:[{reason:'quotaExceeded'}]}}),{status:403});}});
  await expect(api.channelPresence(['UCtest'])).rejects.toMatchObject({code:'quota-daily'});
  await expect(api.channelPresence(['UCtest'])).rejects.toMatchObject({code:'quota-exhausted'});
  expect(calls).toBe(1);
});
it('looks up notified videos by id as uploads items with the real live state, skipping malformed and foreign items', async () => {
  const channelId = 'UC9EWrkZoT3agfx45s6FdVtQ', snippet = { publishedAt: '2026-10-30T05:50:00Z', channelId, title: ' 直播 ', description: 'd', thumbnails: { default: { url: 'https://i.ytimg.com/vi/zpqFQ8ilYD0/default.jpg?v=6a1b' } }, channelTitle: '蔣萬安', liveBroadcastContent: 'upcoming' };
  const { api, fetcher } = client(response({ items: [{ id: 'zpqFQ8ilYD0', snippet }, { id: 'Abc12345678', snippet: { ...snippet, channelId: 'nope' } }, { id: 'Other123456', snippet }, { id: 'Bare1234567' }] }));
  expect(await api.videoUploads(['zpqFQ8ilYD0', 'Abc12345678', 'Bare1234567'])).toEqual([{ id: '', videoId: 'zpqFQ8ilYD0', publishedAt: '2026-10-30T05:50:00Z', channelId, title: '直播', description: 'd', thumbnails: snippet.thumbnails.default.url, channelTitle: '蔣萬安', playlistId: 'UU9EWrkZoT3agfx45s6FdVtQ', position: 0, liveBroadcastContent: 'upcoming' }]);
  const url = new URL(String(fetcher.mock.calls[0]![0]));
  expect([url.pathname, url.searchParams.get('part'), url.searchParams.get('id')]).toEqual(['/youtube/v3/videos', 'snippet', 'zpqFQ8ilYD0,Abc12345678,Bare1234567']);
  expect(await client().api.videoUploads([])).toEqual([]);
});
it('finds the channel of one video with a single videos.list unit, null for an unavailable video, and refuses malformed answers', async () => {
  const channelId = 'UC9EWrkZoT3agfx45s6FdVtQ';
  const { api, fetcher, ledger } = client(response({ items: [{ id: 'zpqFQ8ilYD0', snippet: { channelId, title: 't' } }] }), response({ items: [] }), response({ items: [{ id: 'zpqFQ8ilYD0', snippet: { channelId: 'nope' } }] }), response({ items: [{ id: 'Other123456', snippet: { channelId } }] }));
  expect(await api.videoChannelId('zpqFQ8ilYD0')).toBe(channelId);
  const url = new URL(String(fetcher.mock.calls[0]![0]));
  expect([url.pathname, url.searchParams.get('part'), url.searchParams.get('id')]).toEqual(['/youtube/v3/videos', 'snippet', 'zpqFQ8ilYD0']);
  expect(await api.videoChannelId('privatevid1')).toBeNull();
  await expect(api.videoChannelId('zpqFQ8ilYD0')).rejects.toMatchObject({ code: 'invalid-response' });
  await expect(api.videoChannelId('zpqFQ8ilYD0')).rejects.toMatchObject({ code: 'invalid-response' });
  expect(ledger.precharge).toHaveBeenCalledTimes(4);
  await expect(api.videoChannelId('short')).rejects.toMatchObject({ code: 'request-failed' }); expect(fetcher).toHaveBeenCalledTimes(4);
});
it('reads only the video ids of a playlist page, so a private or deleted entry cannot invalidate it', async () => {
  const { api, fetcher } = client(response({ items: [{ contentDetails: { videoId: 'dKGM2rzKRjs', videoPublishedAt: '2026-10-30T01:26:00Z' } }, { snippet: { title: 'Private video', thumbnails: {} }, contentDetails: { videoId: 'Private1234' } }, { contentDetails: { videoId: 'dKGM2rzKRjs' } }, { contentDetails: {} }, { contentDetails: { videoId: 'bad id' } }, null], nextPageToken: 'more' }));
  expect(await api.playlistVideoIds('PLWDKpvlDapjQ', 50)).toEqual({ videoIds: ['dKGM2rzKRjs', 'Private1234'], malformed: 3, nextPageToken: 'more' });
  const url = new URL(String(fetcher.mock.calls[0]![0]));
  expect([url.pathname, url.searchParams.get('part'), url.searchParams.get('playlistId'), url.searchParams.get('maxResults')]).toEqual(['/youtube/v3/playlistItems', 'contentDetails', 'PLWDKpvlDapjQ', '50']);
  await expect(client().api.playlistVideoIds('UUabcdefghijkl')).rejects.toMatchObject({ code: 'request-failed' });
});
it('charges each key on its own slot and moves on when a key share is spent or refused by Google', async () => {
  const { youtubeKeySlot, YoutubeError } = await import('../src/quota.js');
  const a = youtubeKeySlot('unit-key-a'), b = youtubeKeySlot('unit-key-b');
  expect(a).toMatch(/^youtube_data_api_v3:key:[0-9a-f]{12}$/); expect(a).not.toBe(b); expect(a).not.toContain('unit-key');
  const okBody = { items: [{ id: 'Abc12345678', statistics: { viewCount: '7' } }] }, ok = response(okBody);
  const spent = { precharge: vi.fn(async (_t: number, _u?: number, slot?: string) => { if (slot === a) throw new YoutubeError('quota-key-budget'); return '2026-10-11'; }), markDailyExhausted: vi.fn(), markKeyExhausted: vi.fn() };
  const fetcher = vi.fn().mockResolvedValueOnce(ok);
  const api = new YoutubeDataApiClient({ keys: ['unit-key-a', 'unit-key-b'], ledger: spent, fetcher, now });
  expect((await api.videoStatistics(['Abc12345678'])).get('Abc12345678')?.viewCount).toBe(7);
  expect(fetcher).toHaveBeenCalledTimes(1); expect(new URL(String(fetcher.mock.calls[0]![0])).searchParams.get('key')).toBe('unit-key-b');
  expect(spent.precharge.mock.calls.map(call => call[2])).toEqual([a, b]);
  const daily = { precharge: vi.fn().mockResolvedValue('2026-10-11'), markDailyExhausted: vi.fn(), markKeyExhausted: vi.fn() };
  const refusing = new YoutubeDataApiClient({ keys: ['unit-key-a', 'unit-key-b'], ledger: daily, now, fetcher: vi.fn().mockResolvedValueOnce(response({ error: { errors: [{ reason: 'quotaExceeded' }] } }, 403)).mockResolvedValueOnce(response(okBody)) });
  await refusing.videoStatistics(['Abc12345678']);
  expect(daily.markKeyExhausted).toHaveBeenCalledWith('2026-10-11', a); expect(daily.markDailyExhausted).not.toHaveBeenCalled();
});
it('stops without a request when every key share is spent, and trips the shared breaker only when Google refused them all', async () => {
  const { YoutubeError } = await import('../src/quota.js');
  const fetcher = vi.fn();
  const mixed = { precharge: vi.fn().mockRejectedValueOnce(new YoutubeError('quota-key-exhausted')).mockRejectedValueOnce(new YoutubeError('quota-key-budget')), markDailyExhausted: vi.fn() };
  await expect(new YoutubeDataApiClient({ keys: ['k1', 'k2'], ledger: mixed, fetcher, now }).channelPresence(['UCtest'])).rejects.toMatchObject({ code: 'quota-budget' });
  expect(mixed.markDailyExhausted).not.toHaveBeenCalled();
  const gone = { precharge: vi.fn().mockRejectedValue(new YoutubeError('quota-key-exhausted')), markDailyExhausted: vi.fn() };
  const api = new YoutubeDataApiClient({ keys: ['k1', 'k2'], ledger: gone, fetcher, now });
  await expect(api.channelPresence(['UCtest'])).rejects.toMatchObject({ code: 'quota-exhausted' });
  expect(gone.markDailyExhausted).toHaveBeenCalledWith('2026-10-11'); expect(fetcher).not.toHaveBeenCalled();
  await expect(api.channelPresence(['UCtest'])).rejects.toMatchObject({ code: 'quota-exhausted' }); expect(gone.precharge).toHaveBeenCalledTimes(2);
});
it('tries the least-used key first, keeps configured order on ties, puts refused keys last and survives a usage read failure', async () => {
  const { youtubeKeySlot } = await import('../src/quota.js');
  const a = youtubeKeySlot('unit-key-a'), b = youtubeKeySlot('unit-key-b');
  const used = (fetcher: ReturnType<typeof vi.fn>) => new URL(String(fetcher.mock.calls[0]![0])).searchParams.get('key');
  const run = async (keyUsage: () => Promise<Map<string, { used: number; exhausted: boolean }>>) => {
    const fetcher = vi.fn().mockResolvedValueOnce(response({ items: [{ id: 'Abc12345678', statistics: { viewCount: '1' } }] }));
    await new YoutubeDataApiClient({ keys: ['unit-key-a', 'unit-key-b'], ledger: { precharge: vi.fn().mockResolvedValue('2026-10-11'), markDailyExhausted: vi.fn(), keyUsage }, fetcher, now }).videoStatistics(['Abc12345678']);
    return used(fetcher);
  };
  expect(await run(async () => new Map([[a, { used: 700, exhausted: false }], [b, { used: 650, exhausted: false }]]))).toBe('unit-key-b');
  expect(await run(async () => new Map([[a, { used: 5, exhausted: false }], [b, { used: 5, exhausted: false }]]))).toBe('unit-key-a');
  expect(await run(async () => new Map([[a, { used: 5, exhausted: false }]]))).toBe('unit-key-b');
  expect(await run(async () => new Map([[a, { used: 1, exhausted: true }], [b, { used: 9000, exhausted: false }]]))).toBe('unit-key-b');
  expect(await run(async () => { throw new Error('db down'); })).toBe('unit-key-a');
});

it('spare quota is what the shared budget is ahead of an even Pacific-day pace, keeping a 15% reserve', async () => {
  const { MysqlQuotaLedger, pacificDayFraction } = await import('../src/quota.js');
  // 2026-12-11 20:00Z is noon PST: half the quota day has elapsed.
  const noon = new Date('2026-12-11T20:00:00Z');
  expect(pacificDayFraction(noon)).toBe(0.5);
  expect(pacificDayFraction(new Date('2026-12-11T08:00:00Z'))).toBe(0);
  expect(pacificDayFraction(new Date('2026-07-11T19:00:00Z'))).toBe(0.5); // PDT
  const ledger = (row: Record<string, unknown> | undefined) => {
    const params: unknown[][] = [];
    const db = { query: async (_sql: string, p: unknown[]) => { params.push(p); return [row ? [row] : [], []]; } } as never;
    return { ledger: new MysqlQuotaLedger(db, 19000, () => noon), params };
  };
  const used = ledger({ consumed_units: 5000, reserved_units: 0, google_exhausted_at: null });
  expect(await used.ledger.spareUnits()).toBe(8075 - 5000);
  expect(used.params[0]).toEqual(['youtube_data_api_v3', '2026-12-11']);
  expect(await ledger(undefined).ledger.spareUnits()).toBe(8075);
  expect(await ledger({ consumed_units: 9000, reserved_units: 0, google_exhausted_at: null }).ledger.spareUnits()).toBe(0);
  expect(await ledger({ consumed_units: 10, reserved_units: 0, google_exhausted_at: '2026-12-11 19:00:00' }).ledger.spareUnits()).toBe(0);
});
