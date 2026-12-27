import type { FastifyInstance } from 'fastify';

// ServerResponse closes on both completion and disconnect, even when the
// inbound body was fully read and Fastify never sees an abort or onResponse.
// Keep only a count. A request ID can be reused or survive a client abort.
export function trackResponses(app: FastifyInstance) {
  let size = 0;
  app.addHook('onRequest', async (_request, reply) => {
    const response = reply.raw;
    if (response.destroyed) return;
    size++;
    function done() {
      response.off('finish', done);
      response.off('close', done);
      size--;
    }
    response.once('finish', done);
    response.once('close', done);
  });
  return { get size() { return size; } };
}

export function registerDrainGuard(app: FastifyInstance, stopping: () => boolean) {
  app.addHook('onRequest', async (request, reply) => {
    if (!stopping() || request.url === '/up') return;
    // The gateway can still serve the static policy without using a retiring UI or database.
    if (request.routeOptions.url === '/robots.txt' && ['GET','HEAD'].includes(request.method)) return;
    if (['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(request.socket.remoteAddress ?? '')) return;
    return reply.code(503).send({ status: 'draining' });
  });
}
