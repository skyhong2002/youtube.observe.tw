import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const launcher = join(dirname(fileURLToPath(import.meta.url)), '..', 'runtime', 'launcher.mjs');

function fixtures() {
  const dir = mkdtempSync(join(tmpdir(), 'launcher-test-'));
  const counter = join(dir, 'gateway-starts');
  // The gateway crashes like a V8 heap abort until it has started `crashes` times.
  const allocatorCheck = "process.env.MALLOC_ARENA_MAX==='2' && process.env.MALLOC_TRIM_THRESHOLD_==='131072'";
  const gateway = join(dir, 'gateway.mjs');
  writeFileSync(gateway, `import {readFileSync,writeFileSync,existsSync} from 'node:fs';
const f=${JSON.stringify(counter)};const n=(existsSync(f)?Number(readFileSync(f,'utf8')):0)+1;writeFileSync(f,String(n));
process.stdout.write(JSON.stringify({event:'fixture-gateway',n,allocator:${allocatorCheck},nodeOptions:process.env.NODE_OPTIONS})+'\\n');
if(n<=Number(process.env.FIXTURE_CRASHES))process.kill(process.pid,'SIGABRT');
else setInterval(()=>{},1000);`);
  const ui = join(dir, 'ui.mjs');
  writeFileSync(ui, `process.stdout.write(JSON.stringify({event:'fixture-ui',allocator:${allocatorCheck},bounded:process.env.NODE_OPTIONS==='--max-old-space-size=384 --max-semi-space-size=16'})+'\\n');setInterval(()=>{},1000);`);
  return { dir, counter, gateway, ui };
}

function run(f, env, untilFn, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const proc = spawn(process.execPath, [launcher, 'web'], {
      env: { ...process.env, RUNTIME_GATEWAY_ENTRY: f.gateway, RUNTIME_UI_ENTRY: f.ui, RUNTIME_GATEWAY_RESTART_BASE_MS: '20', RUNTIME_DIAGNOSTIC_DIR: f.dir, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    const events = () => out.split('\n').filter(l => l.startsWith('{')).map(l => JSON.parse(l));
    const timer = setTimeout(() => { proc.kill('SIGKILL'); reject(new Error('timeout: ' + out)); }, timeoutMs);
    proc.stdout.on('data', d => {
      out += d;
      if (untilFn && untilFn(events())) { untilFn = null; proc.kill('SIGTERM'); }
    });
    proc.on('exit', (code, signal) => { clearTimeout(timer); resolve({ code, signal, events: events() }); });
  });
}

test('a crashed gateway is respawned alone while the ui keeps running', async () => {
  const f = fixtures();
  const result = await run(f, { FIXTURE_CRASHES: '2' }, ev => ev.filter(e => e.event === 'fixture-gateway').length === 3);
  const uiStarts = result.events.filter(e => e.event === 'fixture-ui');
  assert.equal(uiStarts.length, 1, 'ui must not restart');
  const respawns = result.events.filter(e => e.event === 'runtime-child-respawn');
  assert.deepEqual(respawns.map(e => e.attempt), [1, 2]);
  assert.ok(respawns[1].delayMs > respawns[0].delayMs, 'backoff grows');
  const exits = result.events.filter(e => e.event === 'runtime-child-exit' && e.role === 'gateway' && !e.stopping);
  assert.ok(exits.every(e => e.signal === 'SIGABRT'));
  assert.equal(result.code, 0, 'graceful SIGTERM after recovery exits 0');
  const opts = result.events.find(e => e.event === 'fixture-gateway').nodeOptions;
  assert.match(opts, /--max-old-space-size=512/);
  assert.match(opts, /--max-semi-space-size=16/);
  assert.match(opts, /--heapsnapshot-near-heap-limit=1/);
  assert.ok(opts.includes(`--diagnostic-dir=${f.dir}`));
  assert.ok(uiStarts[0].bounded && uiStarts[0].allocator);
  assert.ok(result.events.filter(e => e.event === 'fixture-gateway').every(e => e.allocator));
});

test('without a writable diagnostic directory the gateway runs without heap snapshots', async () => {
  const f = fixtures();
  const result = await run(f, { FIXTURE_CRASHES: '0', RUNTIME_DIAGNOSTIC_DIR: join(f.dir, 'missing') }, ev => ev.some(e => e.event === 'fixture-gateway'));
  const opts = result.events.find(e => e.event === 'fixture-gateway').nodeOptions;
  assert.equal(opts, '--max-old-space-size=512 --max-semi-space-size=16');
});

test('repeated gateway crashes still stop the task so Swarm replaces it', async () => {
  const f = fixtures();
  const result = await run(f, { FIXTURE_CRASHES: '100', RUNTIME_GATEWAY_RESTART_LIMIT: '2' });
  assert.notEqual(result.code, 0);
  assert.equal(result.events.filter(e => e.event === 'runtime-child-respawn').length, 2);
  assert.equal(Number(readFileSync(f.counter, 'utf8')), 3);
  const uiExit = result.events.find(e => e.event === 'runtime-child-exit' && e.role === 'ui');
  assert.equal(uiExit?.stopping, true, 'ui is stopped by the launcher, not crashed');
  assert.ok(existsSync(f.counter));
});
