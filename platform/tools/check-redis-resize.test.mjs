import test from 'node:test';
import assert from 'node:assert/strict';
import { checkRedisResize } from './check-redis-resize.mjs';

function before() {
  return {
    services: {
      redis: {
        image: 'redis@sha256:' + 'a'.repeat(64),
        command: ['redis-server', '/run/secrets/fixture.conf'],
        volumes: [{ type: 'bind', source: '/fixture', target: '/data' }],
        secrets: [{ source: 'fixture', target: 'fixture.conf', mode: 256 }],
        deploy: { resources: { limits: { memory: '224M', cpus: '0.25' } },
          update_config: { order: 'stop-first' } },
        healthcheck: { interval: '15s' },
      },
      scheduler: { image: 'fixture', environment: { MODE: 'private-fixture' } },
    },
    secrets: { fixture: { external: true } },
  };
}
function proposed() {
  const config = before();
  config.services.redis.command.push('--maxmemory', '256mb');
  config.services.redis.deploy.resources.limits.memory = '384M';
  return config;
}
test('accepts only the two coordinated changes without modifying either input', () => {
  const a = before(), b = proposed();
  checkRedisResize(a, b);
  assert.deepEqual(a, before());
  assert.deepEqual(b, proposed());
  assert.throws(() => checkRedisResize(a, before()));
  assert.throws(() => checkRedisResize(b, a));
});
test('rejects either half alone, unit mistakes, eviction changes and unrelated changes', () => {
  for (const edit of [
    c => c.services.redis.command.splice(2),
    c => { c.services.redis.deploy.resources.limits.memory = '224M'; },
    c => { c.services.redis.deploy.resources.limits.memory = '384'; },
    c => { c.services.redis.command[3] = '256mib'; },
    c => c.services.redis.command.push('--maxmemory-policy', 'allkeys-lru'),
    c => { c.services.redis.command[1] += '.new'; },
    c => { c.services.redis.deploy.update_config.order = 'start-first'; },
    c => { c.services.redis.volumes[0].source = '/empty'; },
    c => { c.services.redis.secrets[0].mode = 292; },
    c => { c.services.redis.healthcheck.interval = '1m'; },
    c => { c.services.redis.image = 'redis:latest'; },
    c => { delete c.secrets; },
    c => { delete c.services.scheduler; },
    c => { c.services.scheduler.environment.MODE = 'different'; },
  ]) {
    const b = proposed();
    edit(b);
    assert.throws(() => checkRedisResize(before(), b), /^Error: UNEXPECTED_REDIS_RESIZE_DIFF$/);
  }
});
test('rejects a drifted base even when both sides share it', () => {
  for (const edit of [
    c => { c.services.redis.command[0] = 'sh'; },
    c => { c.services.redis.command[1] = '/tmp/other'; },
    c => c.services.redis.command.push('--maxmemory', '160mb'),
    c => { c.services.redis.deploy.update_config.order = 'start-first'; },
    c => { c.services.redis.image = 'redis:latest'; },
  ]) {
    const a = before(), b = proposed();
    edit(a); edit(b);
    assert.throws(() => checkRedisResize(a, b), /UNEXPECTED_REDIS_RESIZE_BASE/);
  }
  const a = before();
  a.services.redis.deploy.resources.limits.memory = '192M';
  for (const invalid of [a, null, {}, { services: { redis: {} } }]) {
    assert.throws(() => checkRedisResize(invalid, proposed()), /UNEXPECTED_REDIS_RESIZE_BASE/);
  }
});
