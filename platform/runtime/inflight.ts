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
