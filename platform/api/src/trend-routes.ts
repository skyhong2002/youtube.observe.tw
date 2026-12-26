import type { FastifyInstance } from 'fastify';
import type { TrendWindow } from '../../shared/keyword-trends.js';
import { privateAuthReply, type AuthRuntime } from './auth/index.js';
import { boundedLimiter } from './rate-limit.js';
import { TrendStore, validWindow } from './trend-store.js';
import { BadQuery } from './reports/query.js';

export function configuredTrends() {
    const path = process.env.TS_TREND_DB;
    return path ? new TrendStore(path) : undefined;
}

export async function registerTrendRequests(app: FastifyInstance, auth: AuthRuntime, store?: TrendStore) {
    if (!store) return;
    app.addHook('onClose', async () => store.close());
    const allow = boundedLimiter(12, 60000, 100);
    app.route<{ Querystring: TrendWindow }>({
        method: ['GET', 'POST'],
        url: '/auth/keyword-trends',
        bodyLimit: 1024,
        async handler(req, reply) {
            privateAuthReply(reply);
            const write = req.method === 'POST';
            const user = write ? await auth.requireReader(req, reply, true) : null;
            if (write && !user) return reply;
            const now = Date.now();
            const w = req.query;
            try {
                if (!validWindow(w)) throw new BadQuery();
                if (user) {
                    const actor = auth.actor(user);
                    if (!allow(actor, now) || store.enqueue(w, actor, now) === 'quota')
                        return reply.code(429).send({ error: { code: 'RATE_LIMITED' } });
                }
                return store.status(w, now);
            } catch (error) {
                return reply.code(error instanceof BadQuery ? 400 : 503).send({ error: { code: 'TREND_UNAVAILABLE' } });
            }
        },
    });
}
