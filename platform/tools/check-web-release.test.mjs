import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkWebRelease, checkWorkers } from './check-web-release.mjs';

const image = 'sha256:' + 'a'.repeat(64);
const name = 'youtube-board-web-diagnostics';
const target = '/var/lib/youtube-board/diagnostics';
function fixture() {
  const compose = { services: { web: { image, volumes: [{ type: 'volume', source: name, target }] } },
    volumes: { [name]: { external: true } } };
  const live = { image, stackImage: image, mounts: [{ Type: 'volume', Source: name, Target: target }] };
  return { compose, live };
}

test('reject a mutable web tag even when the task resolves to the intended local ID', () => {
  const { compose, live } = fixture();
  checkWebRelease(compose, image, live);
  for (const ref of ['web:issue42', 'web@' + image, image.slice(0, -1), image.toUpperCase()]) {
    assert.throws(() => checkWebRelease(compose, ref), /PINNED/);
    assert.throws(() => checkWebRelease(compose, image, { ...live, image: ref }), /SWARM_WEB/);
  }
  compose.services.web.image = 'sha256:' + 'b'.repeat(64);
  assert.throws(() => checkWebRelease(compose, image, live), /DOKPLOY_WEB/);
});

test('reject a lost, stack-prefixed or read-only diagnostics volume', () => {
  const { compose, live } = fixture();
  assert.throws(() => checkWebRelease(compose, image, { ...live, mounts: [] }), /SWARM_DIAGNOSTICS/);
  live.mounts[0].ReadOnly = true;
  assert.throws(() => checkWebRelease(compose, image, live), /SWARM_DIAGNOSTICS/);
  compose.volumes[name].external = false;
  assert.throws(() => checkWebRelease(compose, image), /DOKPLOY_DIAGNOSTICS/);
});

test('all three systemd jobs must have completed successfully on the new release', () => {
  const good = { ActiveState: 'inactive', Result: 'success', ExecMainStatus: '0', ExecMainStartTimestamp: 'Mon 2026-12-14 11:47:00 UTC' };
  const after = Date.parse('2026-12-14T11:45:00Z') / 1000;
  checkWorkers(after, () => good);
  for (const job of ['recent', 'release-check', 'avatars']) {
    for (const patch of [{ Result: 'exit-code' }, { ExecMainStatus: '1' }, { ActiveState: 'activating' },
      { ExecMainStartTimestamp: 'Mon 2026-12-14 11:43:00 UTC' }]) {
      assert.throws(() => checkWorkers(after, unit => unit === 'youtube-board-ts-' + job + '.service'
        ? { ...good, ...patch } : good), new RegExp(job));
    }
  }
});
