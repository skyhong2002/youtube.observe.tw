import { isDeepStrictEqual } from 'node:util';

// Compare objects from docker compose config --no-env-resolution --no-interpolate --format json.
// Keep the full documents in the release process. Never include their contents in an error.
export function checkRedisResize(before, proposed) {
  const redis = before?.services?.redis;
  const command = redis?.command;
  if (typeof redis?.image !== 'string' || !/^redis@sha256:[a-f0-9]{64}$/.test(redis.image) ||
      !Array.isArray(command) || command.length !== 2 || command[0] !== 'redis-server' ||
      typeof command[1] !== 'string' || !/^\/run\/secrets\/[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(command[1]) ||
      redis.deploy?.resources?.limits?.memory !== '224M' ||
      redis.deploy?.update_config?.order !== 'stop-first') {
    throw new Error('UNEXPECTED_REDIS_RESIZE_BASE');
  }

  const expected = structuredClone(before);
  expected.services.redis.command.push('--maxmemory', '256mb');
  expected.services.redis.deploy.resources.limits.memory = '384M';
  if (!isDeepStrictEqual(expected, proposed)) throw new Error('UNEXPECTED_REDIS_RESIZE_DIFF');
}
