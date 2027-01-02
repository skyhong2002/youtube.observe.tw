import { spawn } from 'node:child_process';
import { accessSync, constants, statSync } from 'node:fs';

const role = process.argv[2] ?? 'web';
if (!['web', 'worker', 'scheduler'].includes(role)) throw new Error('Runtime role must be web, worker or scheduler');
// Test-only overrides; production uses the defaults below.
const gatewayEntry = process.env.RUNTIME_GATEWAY_ENTRY ? [process.env.RUNTIME_GATEWAY_ENTRY] : ['--import', 'tsx', 'runtime/server.ts'];
const uiEntry = process.env.RUNTIME_UI_ENTRY ? [process.env.RUNTIME_UI_ENTRY] : ['runtime/next-cache-guard.cjs'];
// A crashed gateway (e.g. V8 heap limit, #42) is respawned alone so Next keeps
// serving and the task is not replaced. Repeated crashes still stop the task.
const GATEWAY_RESTART_LIMIT = Number(process.env.RUNTIME_GATEWAY_RESTART_LIMIT ?? 5);
const GATEWAY_RESTART_WINDOW_MS = 10 * 60_000;
const GATEWAY_RESTART_BASE_MS = Number(process.env.RUNTIME_GATEWAY_RESTART_BASE_MS ?? 1000);
// Heap snapshots can be hundreds of MB. Write them only to a dedicated writable
// directory (a host volume in production); never to /tmp, which is a small tmpfs.
const diagnosticDir = process.env.RUNTIME_DIAGNOSTIC_DIR ?? '/var/lib/youtube-board/diagnostics';
// Leave room for both old generations and native allocations in one cgroup.
// Bound V8's young generation and glibc arenas only in the two web children.
const webMemory = { MALLOC_ARENA_MAX: '2', MALLOC_TRIM_THRESHOLD_: '131072' };
function writableDirectory(path) {
  try { if (!statSync(path).isDirectory()) return false; accessSync(path, constants.W_OK); return true; } catch { return false; }
}
const gatewayNodeOptions = ['--max-old-space-size=512', '--max-semi-space-size=16', ...(writableDirectory(diagnosticDir) ? ['--heapsnapshot-near-heap-limit=1', `--diagnostic-dir=${diagnosticDir}`] : [])].join(' ');
const children = new Set();
const termSent = new Set();
function terminate(child) { termSent.add(child); child.kill('SIGTERM'); }
let stopping = false;
let exitCode = 0;
let gateway;
let ui, dashboard;
const gatewayCrashes = [];
let respawnTimer;
function child(args, extra = {}, onUnexpectedExit) {
  const processChild = spawn(process.execPath, args, { stdio: 'inherit', env: { ...process.env, ...extra } });
  children.add(processChild);
  processChild.once('error', () => { process.stderr.write('Runtime child failed to start\n'); stop(1); });
  processChild.once('exit', (code, signal) => {
    process.stdout.write(JSON.stringify({ event: 'runtime-child-exit', role: processChild === gateway ? 'gateway' : processChild === ui ? 'ui' : processChild === dashboard ? 'dashboard' : role, code, signal, stopping }) + '\n');
    if (!stopping && onUnexpectedExit?.(processChild)) return;
    if (!stopping) stop(code || 1);
    else if ((signal && signal !== 'SIGTERM') || (code && code !== 0 && !(code === 143 && termSent.has(processChild)))) exitCode = 1;
    if (stopping && processChild === gateway) {
      for (const renderer of [ui,dashboard]) if(renderer && renderer.exitCode===null && renderer.signalCode===null) terminate(renderer);
    }
    finish();
  });
  return processChild;
}
function finish() { if (stopping && [...children].every(p => p.exitCode !== null || p.signalCode !== null)) process.exit(exitCode); }
function stop(code) {
  if (stopping) return;
  stopping = true; exitCode = code; process.exitCode = code;
  clearTimeout(respawnTimer);
  if (gateway && gateway.exitCode === null && gateway.signalCode === null) terminate(gateway);
  else for (const processChild of children) terminate(processChild);
  setTimeout(() => { for (const processChild of children) processChild.kill('SIGKILL'); process.exit(1); }, role === 'worker' ? 250000 : 28000).unref();
  finish();
}
function startGateway() {
  gateway = child(gatewayEntry, { ...webMemory, NODE_OPTIONS: gatewayNodeOptions, UI_ORIGIN: 'http://127.0.0.1:3100', TS_LOCAL_DASHBOARD: dashboard?'1':'0' }, respawnGateway);
}
function respawnGateway(crashed) {
  const at = Date.now();
  gatewayCrashes.push(at);
  while (gatewayCrashes.length && at - gatewayCrashes[0] > GATEWAY_RESTART_WINDOW_MS) gatewayCrashes.shift();
  if (gatewayCrashes.length > GATEWAY_RESTART_LIMIT) return false;
  children.delete(crashed);
  const delay = Math.min(30_000, GATEWAY_RESTART_BASE_MS * 2 ** (gatewayCrashes.length - 1));
  process.stdout.write(JSON.stringify({ event: 'runtime-child-respawn', role: 'gateway', attempt: gatewayCrashes.length, delayMs: delay }) + '\n');
  respawnTimer = setTimeout(() => { if (!stopping) startGateway(); }, delay);
  return true;
}
process.once('SIGTERM', () => stop(0));
process.once('SIGINT', () => stop(0));
if (role === 'worker') child(['--import', 'tsx', 'runtime/worker.ts'], { NODE_OPTIONS: '--max-old-space-size=384' });
else if (role === 'scheduler') child(['--import', 'tsx', 'runtime/scheduler.ts'], { NODE_OPTIONS: '--max-old-space-size=128' });
else {
  ui = child(uiEntry, { ...webMemory, HOSTNAME: '127.0.0.1', PORT: '3100', NODE_OPTIONS: '--max-old-space-size=384 --max-semi-space-size=16', YOUTUBE_API_BASE_URL: `http://127.0.0.1:${process.env.PORT ?? 8000}/api/v1` });
  if(!process.env.RUNTIME_UI_ENTRY)dashboard=child(uiEntry,{...webMemory,HOSTNAME:'127.0.0.1',PORT:'3101',NODE_OPTIONS:'--max-old-space-size=320 --max-semi-space-size=16',YOUTUBE_API_BASE_URL:`http://127.0.0.1:${process.env.PORT??8000}/api/v1`});
  startGateway();
}
