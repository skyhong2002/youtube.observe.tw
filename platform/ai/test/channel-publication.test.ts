import assert from 'node:assert/strict';
import type { Connection } from 'mysql2/promise';
import { it } from 'vitest';
import { runDailyPipeline } from '../src/pipeline.js';
import { RetryableProviderError } from '../src/provider.js';
import { canRecoverScheduled, runAi } from '../src/runner.js';

const input = { kind: 'channel' as const, channelId: 76, userToken: 'PRIVATE_FIXTURE', from: '2040-01-01 00:00:00', to: '2040-01-01 23:59:59' };
const videos = Array.from({ length: 10 }, (_, i) => ({
  pk: String(i + 1), u_id: 76, videoId: 'ABCDEFGHIJ' + i, title: 'private input', publishedAt: input.from, viewCount: '1',
}));
const events = videos.slice(0, 3).map(({ videoId }, i) => ({
  事件: 'fixture' + i, 描述: 'private response', 角度: '無法判斷', 陣營: '無法判斷', 分類: '新聞',
  關鍵字: [], 人物: [], 地名: [], 類型: [], videoId: [videoId],
}));

function fixture(fault = '') {
  const error = new Error('private exception with identifiers');
  const writes: {sql: string; params: unknown[]}[] = [];
  let prior: Record<string, unknown> | undefined;
  const counts = { calls: 0, releases: 0, projections: 0 };
  const db = {
    async query(sql: string) {
      if (sql.startsWith('SELECT u_id,COUNT')) return [[{ u_id: 76, n: videos.length }]];
      if (sql.startsWith('SELECT COUNT(*) n FROM urt_video')) return [[{ n: videos.length }]];
      if (sql.startsWith('SELECT v.pk')) return [videos];
      if (sql.includes('GET_LOCK')) return [[{ acquired: 1 }]];
      if (sql.startsWith('SELECT * FROM ts_ai_runs')) return [prior ? [prior] : []];
      if (sql.includes('IS_USED_LOCK')) return [[{ owned: fault === 'lost' ? 0 : 1 }]];
      if (sql.startsWith('SELECT pk,u_id,videoId')) {
        if (fault === 'read') throw error;
        return [fault === 'drift' ? videos.slice(1) : videos];
      }
      if (sql.startsWith('SELECT pk,result_json,ai_type')) {
        if (fault === 'lookup') throw error;
        return [['pin', 'update'].includes(fault) ? [{ pk: 9 }] : []];
      }
      if (sql.includes('RELEASE_LOCK')) { counts.releases++; return [[]]; }
      throw new Error('unexpected query');
    },
    async execute(sql: string, params: unknown[]) {
      writes.push({ sql, params });
      if (sql.startsWith('INSERT INTO ts_ai_runs')) prior = { input_json: params[4] };
      if (sql.includes('SET status=IF') && fault === 'read') throw new Error('journal unavailable');
      if (sql.includes("SET status='validated'")) {
        if (fault === 'save') throw error;
        Object.assign(prior!, { status: 'validated', result_json: params[0], provider_json: params[1] });
      }
      if (sql.includes('SET target_pk=') && fault === 'pin') throw error;
      if (sql.includes('urt_channel_ai')) {
        if (fault === 'insert') throw error;
        if (fault === 'update') return [{ affectedRows: 0 }];
        counts.projections++;
      }
      if (sql.includes("SET status='published'") && fault === 'publish') throw error;
      return [{ affectedRows: 1, insertId: 9 }];
    },
  } as unknown as Connection;
  const options = {
    execute: true, modelAlias: 'sky-quality',
    assertAuthorized() { if (fault === 'denied' && counts.calls) throw error; },
    provider: { async complete() {
      counts.calls++;
      if (fault === 'transient') throw new RetryableProviderError('private provider error');
      return { requestedModel: 'sky-fast', model: 'fixture', usage: null, content: JSON.stringify({ events: fault === 'invalid' ? [] : events }) };
    } },
  };
  return { db, options, counts, writes, error };
}

async function captureWarnings(run: () => Promise<unknown>, broken = false) {
  const original = console.warn, warnings: unknown[][] = [];
  console.warn = (...args: unknown[]) => { warnings.push(args); if (broken) throw new Error('log unavailable'); };
  try { await run(); } finally { console.warn = original; }
  return warnings;
}

for (const [fault, stage, reason] of [
  ['save', 'save_validated'], ['denied', 'authorization'], ['lost', 'lock_check', 'writer lock lost'],
  ['read', 'source_recheck'], ['drift', 'source_recheck', 'source changed'], ['lookup', 'target_lookup'],
  ['pin', 'record_target'], ['insert', 'projection_write'], ['update', 'projection_write', 'target changed'],
  ['publish', 'publish_journal'],
] as const) {
  it('reports only the channel publication stage for ' + fault, async () => {
    const { db, options, counts, writes, error } = fixture(fault);
    const warnings = await captureWarnings(() => assert.rejects(runAi(db, input, options),
      (e: unknown) => reason ? e instanceof Error && e.message.includes(reason) : e === error));
    assert.deepEqual(warnings, [[JSON.stringify({ event: 'ai.channel.publication_failed', stage })]]);
    assert.deepEqual(counts, { calls: 1, releases: 1, projections: fault === 'publish' ? 1 : 0 });
    const failure = writes.at(-1)!;
    assert.match(failure.sql, /status=IF\(result_json IS NULL,'failed','validated'\).*status<>'published'/);
    assert.equal(failure.params[0], 'generation_or_projection_failed');
  });
}

it('keeps the daily gate, original reasons and six withheld conditions even when logging fails', async () => {
  for (const fault of ['drift', 'publish']) {
    const { db, options, counts } = fixture(fault);
    const warnings = await captureWarnings(async () => {
      const result = await runDailyPipeline(db, { kind: 'daily', from: input.from, to: input.to }, { ...options, callLimit: 1 });
      assert.equal(result.status, 'partial_failure');
      assert.equal(result.calls, 1);
      assert.deepEqual(result.rows[0], { workflow: 'ai.channel', channelId: 76, status: 'failed',
        reason: fault === 'drift' ? 'source_changed' : 'generation_or_projection_failed' });
      assert.equal(result.rows.filter(row => (row as {reason?: string}).reason === 'channel_ai_incomplete').length, 6);
    }, true);
    assert.equal(warnings.length, 1);
    assert.equal(counts.releases, 1);
  }
});

it('never starts another attempt or replaces failure history when reusing validated output', async () => {
  const { db, options, counts, writes, error } = fixture('insert');
  const warnings = await captureWarnings(async () => {
    await assert.rejects(runAi(db, input, options), (e: unknown) => e === error);
    writes.length = 0;
    await assert.rejects(runAi(db, input, { ...options, scheduledRecovery: true }), (e: unknown) => e === error);
  });
  assert.equal(counts.calls, 1);
  assert.equal(counts.releases, 2);
  assert.equal(warnings.length, 2);
  assert.deepEqual(writes.map(w => w.sql.split('(')[0]), ['INSERT INTO urt_channel_ai']);
});

it('keeps success, invalid responses, transient failures and explicit retry gates out of publication diagnostics', async () => {
  const warnings = await captureWarnings(async () => {
    const ok = fixture();
    await runAi(ok.db, input, { ...ok.options, execute: false });
    await assert.rejects(runAi(ok.db, input, { ...ok.options, reserveCall() { throw new Error('budget exhausted'); } }), /budget exhausted/);
    assert.equal(ok.counts.calls, 0);
    assert.equal(ok.writes.length, 0);
    assert.equal((await runAi(ok.db, input, ok.options)).status, 'published');
    for (const fault of ['invalid', 'transient']) {
      const { db, options, counts, writes } = fixture(fault);
      await assert.rejects(runAi(db, input, options), fault === 'invalid' ? /valid event count/ : RetryableProviderError);
      const code = writes.at(-1)!.params[0], length = writes.length;
      assert.equal(code, fault === 'invalid' ? 'generation_or_projection_failed' : 'provider_transient');
      await assert.rejects(runAi(db, input, options), /retryFailed/);
      assert.equal(writes.length, length);
      assert.equal(counts.calls, fault === 'invalid' ? 2 : 1);
      const prior = { status: 'failed', failure_code: code, updated_at: '2099-01-01 00:00:00' };
      assert.equal(canRecoverScheduled(prior, true), fault === 'transient');
      assert.equal(canRecoverScheduled({ ...prior, updated_at: '2000-01-01 00:00:00' }, true), true);
      assert.equal(canRecoverScheduled({ ...prior, provider_json: '{"generationAttempts":3}' }, true), false);
    }
  });
  assert.deepEqual(warnings, []);
});
