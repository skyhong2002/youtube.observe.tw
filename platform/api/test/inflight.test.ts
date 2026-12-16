import { request, get } from 'node:http';
import Fastify from 'fastify';
import { expect, it, vi } from 'vitest';
import { trackResponses } from '../../runtime/inflight.js';
import { registerUiProxy } from '../src/ui-proxy.js';

function latch() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

it('counts concurrent responses until finish or close, even after the POST body was read', async () => {
  const app = Fastify();
  const active = trackResponses(app);
  const release = latch();
  const arrived = latch();
  app.post('/slow', async req => {
    if (req.body === 'done') arrived.resolve();
    await release.promise;
    return 'ok';
  });
  app.get('/error', () => { throw new Error('test'); });
  const origin = await app.listen({ host: '127.0.0.1', port: 0 });
  const client = request(origin + '/slow', { method: 'POST', headers: { 'content-type': 'text/plain' } });
  client.on('error', () => {});
  try {
    client.end('done');
    await arrived.promise;
    expect(active.size).toBe(1);
    expect((await app.inject('/error')).statusCode).toBe(500);
    expect(active.size).toBe(1);
    client.destroy();
    await vi.waitFor(() => expect(active.size).toBe(0));
    release.resolve();
    expect((await app.inject({ method: 'POST', url: '/slow', headers: { 'content-type': 'text/plain' }, payload: 'ok' })).statusCode).toBe(200);
    expect(active.size).toBe(0);
  } finally {
    client.destroy();
    release.resolve();
    await app.close();
  }
});

it('cancels a stalled HTML stream when the downstream response closes', async () => {
  const ui = Fastify();
  const app = Fastify();
  const started = latch();
  let closed = false;
  ui.get('/channels/1', (_request, reply) => {
    reply.hijack();
    reply.raw.once('close', () => { closed = true; });
    reply.raw.writeHead(200, { 'content-type': 'text/html' });
    reply.raw.write('<html>');
    started.resolve();
  });
  const origin = await ui.listen({ host: '127.0.0.1', port: 0 });
  app.addHook('onRequest', async req => { req.raw.resume(); });
  await registerUiProxy(app, { origin, htmlSecurity: { assets: new Map(), themeScript: '' } });
  const gateway = await app.listen({ host: '127.0.0.1', port: 0 });
  const client = get(gateway + '/channels/1');
  client.on('error', () => {});
  try {
    await started.promise;
    client.destroy();
    await vi.waitFor(() => expect(closed).toBe(true));
  } finally {
    client.destroy();
    ui.server.closeAllConnections();
    await app.close();
    await ui.close();
  }
});
