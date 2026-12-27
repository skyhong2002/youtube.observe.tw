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

it('keeps the public robots policy available while Next is down and the gateway drains', async () => {
  const app = Fastify();
  const {registerDrainGuard} = await import('../../runtime/inflight.js');
  let stopping = false;
  registerDrainGuard(app, () => stopping);
  await registerUiProxy(app, {origin:'http://127.0.0.1:1',htmlSecurity:{assets:new Map(),themeScript:'theme()'}});
  const remoteAddress = '192.0.2.1';
  try {
    for (stopping of [false,true]) {
      const response=await app.inject({url:'/robots.txt',remoteAddress,headers:{host:'example.invalid'}});
      expect(response.statusCode).toBe(200);
      expect(response.headers['content-type']).toContain('text/plain');
      expect(response.body).toContain('User-Agent: *\nAllow: /\nDisallow: /auth\n');
      expect(response.body).toContain('Disallow: /*&q=\n\nSitemap: https://youtube.observe.tw/sitemap.xml\n');
      expect((await app.inject({method:'HEAD',url:'/robots.txt',remoteAddress})).statusCode).toBe(200);
    }
    for(const url of ['/channels','/robots.txt/extra','/robots.txt%2fextra']){
      const response=await app.inject({url,remoteAddress});
      expect(response.statusCode).toBe(503);
      expect(response.json()).toEqual({status:'draining'});
    }
  } finally {await app.close();}
});
