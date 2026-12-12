import Fastify from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { registerAuth } from '../src/auth/index.js';
import { registerVideoRefresh, type VideoRefreshStore } from '../src/video-refresh.js';
import { authEnv, memoryAuthStore } from './auth-fixture.js';

const path = '/auth/admin/video-refresh/DemoVideo12';
const requestId = '3f2b8c1e-5d4a-4e6f-9a7b-1c2d3e4f5a6b';
const cookie = (headers: Record<string, unknown>, name: string) => {
  const values = headers['set-cookie'];
  return (Array.isArray(values) ? values : [values]).find(value => typeof value === 'string' && value.startsWith(`${name}=`))!.split(';')[0];
};
const apps: ReturnType<typeof Fastify>[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map(app => app.close())); });

async function setup(eligible = true, enabled = true) {
  const app = Fastify(); apps.push(app);
  let email = 'admin@example.test';
  const auth = await registerAuth(app, { env: authEnv, store: memoryAuthStore().store, provider: { authenticate: async () => ({ sub: email, email, name: null, picture: null }) } });
  const store = { read: vi.fn(async () => ({ eligible, request: null })), enqueue: vi.fn(async () => {}), cancel: vi.fn(async () => {}) } satisfies VideoRefreshStore;
  await registerVideoRefresh(app, auth, enabled ? store : null);
  const login = async (identity: string) => {
    email = identity;
    const begin = await app.inject('/auth/google?next=/');
    const state = new URL(begin.headers.location!).searchParams.get('state');
    const done = await app.inject({ url: `/auth/google/callback?code=fixture&state=${state}`, headers: { cookie: cookie(begin.headers, 'yt_dev_oauth') } });
    const session = cookie(done.headers, 'yt_dev_session');
    const me = await app.inject({ url: '/auth/me', headers: { cookie: session } });
    return { cookie: session, origin: authEnv.AUTH_PUBLIC_ORIGIN, 'x-csrf-token': me.json().csrfToken };
  };
  return { app, store, admin: await login('admin@example.test'), reader: await login('reader@example.test') };
}

describe('admin video refresh route', () => {
  it('requires an administrator and CSRF on both queue writes', async () => {
    const { app, admin, reader, store } = await setup();
    expect((await app.inject(path)).statusCode).toBe(401);
    expect((await app.inject({ url: path, headers: reader })).statusCode).toBe(403);
    for (const method of ['POST', 'DELETE'] as const) {
      expect((await app.inject({ method, url: path, headers: reader, payload: { requestId } })).statusCode).toBe(403);
      expect((await app.inject({ method, url: path, headers: { ...admin, 'x-csrf-token': 'wrong' }, payload: { requestId } })).statusCode).toBe(403);
    }
    expect(store.enqueue).not.toHaveBeenCalled();
    expect(store.cancel).not.toHaveBeenCalled();
  });

  it('accepts only exact video/request IDs and returns private status', async () => {
    const { app, admin, store } = await setup();
    expect((await app.inject({ url: path.replace('DemoVideo12', 'invalid'), headers: admin })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: path, headers: admin, payload: { requestId: 'invalid' } })).statusCode).toBe(400);
    const accepted = await app.inject({ method: 'POST', url: path, headers: admin, payload: { requestId } });
    expect(accepted.statusCode).toBe(202);
    expect(accepted.headers['cache-control']).toContain('no-store');
    expect(store.enqueue).toHaveBeenCalledExactlyOnceWith('DemoVideo12', requestId, 'user:1');
    expect((await app.inject({ method: 'DELETE', url: path, headers: admin, payload: { requestId } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'DELETE', url: path, headers: admin, payload: { requestId: requestId.toUpperCase() } })).statusCode).toBe(200);
    expect(store.cancel).toHaveBeenNthCalledWith(2, 'DemoVideo12', requestId);
    expect(store.cancel).toHaveBeenNthCalledWith(1, 'DemoVideo12', requestId);
  });

  it('rejects unknown videos and keeps writes disabled when not configured', async () => {
    const inactive = await setup(false);
    const disabled = await setup(true, false);
    for (const [fixture, code] of [[inactive, 409], [disabled, 503]] as const) {
      const response = await fixture.app.inject({ method: 'POST', url: path, headers: fixture.admin, payload: { requestId } });
      expect(response.statusCode).toBe(code);
      expect(fixture.store.enqueue).not.toHaveBeenCalled();
    }
  });
});
