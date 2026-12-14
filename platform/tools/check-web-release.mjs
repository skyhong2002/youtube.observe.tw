import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const service = 'youtube-board-ts-6oukfq-8na8gq_web';
const volume = 'youtube-board-web-diagnostics';
const target = '/var/lib/youtube-board/diagnostics';
const timers = ['recent', 'release-check', 'avatars'];

function requireCheck(ok, code) {
  if (!ok) throw new Error(code);
}

// ts-worker.py live_image() consumes the service spec, not a running container's ID.
export function checkWebRelease(compose, expected, live) {
  requireCheck(typeof expected === 'string' && /^sha256:[a-f0-9]{64}$/.test(expected), 'PINNED_LIVE_IMAGE_REQUIRED');
  const web = compose?.services?.web;
  requireCheck(web?.image === expected, 'DOKPLOY_WEB_IMAGE_MISMATCH');
  const mounts = web.volumes?.filter(m => m.target === target) ?? [];
  const source = compose.volumes?.[mounts[0]?.source];
  requireCheck(mounts.length === 1 && mounts[0].type === 'volume' && !mounts[0].read_only &&
    source?.external === true && (source.name ?? mounts[0].source) === volume, 'DOKPLOY_DIAGNOSTICS_MISMATCH');
  if (live) {
    requireCheck(live.image === expected && live.stackImage === expected, 'SWARM_WEB_IMAGE_MISMATCH');
    requireCheck(live.mounts?.some(m => m.Target === target && m.Type === 'volume' &&
      m.Source === volume && !m.ReadOnly), 'SWARM_DIAGNOSTICS_MISMATCH');
  }
}

export function checkWorkers(after, inspect) {
  requireCheck(Number.isSafeInteger(after) && after > 0, 'INVALID_RELEASE_EPOCH');
  for (const name of timers) {
    const unit = 'youtube-board-ts-' + name + '.service';
    const state = inspect(unit);
    requireCheck(state.Result === 'success' && state.ExecMainStatus === '0' &&
      state.ActiveState === 'inactive' && Date.parse(state.ExecMainStartTimestamp) >= after * 1000,
      'MISSING_SUCCESS_AFTER_RELEASE ' + unit);
  }
}

if (import.meta.main) {
  const [expected, epoch, ...extra] = process.argv.slice(2);
  const run = (tool, ...args) => execFileSync(tool, args, {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 10000,
    env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' },
  }).trim();
  try {
    requireCheck(!extra.length, 'UNEXPECTED_ARGUMENTS');
    const compose = JSON.parse(readFileSync(0, 'utf8'));
    checkWebRelease(compose, expected);
    requireCheck(run('docker', 'image', 'inspect', '--format', '{{.Id}}', expected) === expected, 'LOCAL_IMAGE_MISMATCH');
    if (epoch !== undefined) {
      const inspect = field => JSON.parse(run('docker', 'service', 'inspect', '--format', '{{json ' + field + '}}', service));
      checkWebRelease(compose, expected, {
        image: inspect('.Spec.TaskTemplate.ContainerSpec.Image'),
        stackImage: inspect('(index .Spec.Labels "com.docker.stack.image")'),
        mounts: inspect('.Spec.TaskTemplate.ContainerSpec.Mounts'),
      });
      checkWorkers(Number(epoch), unit => Object.fromEntries(run('systemctl', 'show', unit,
        '--property=ActiveState,Result,ExecMainStartTimestamp,ExecMainStatus').split('\n').map(line => line.split('='))));
    }
    console.log(epoch === undefined ? 'Web image preflight passed' : 'Web and three worker release checks passed');
  } catch (error) {
    // Never print Compose input, parser excerpts or child command output.
    console.error(/^[A-Z_]+( youtube-board-ts-[a-z-]+\.service)?$/.test(error.message) ? error.message : 'WEB_RELEASE_CHECK_FAILED');
    process.exitCode = 1;
  }
}
