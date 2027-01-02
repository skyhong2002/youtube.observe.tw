import {configuredTrends,registerTrendRequests} from '../api/src/trend-routes.js';
import {registerAuth} from '../api/src/auth/index.js';
import {mysqlApiKeyStore} from '../api/src/reader/api-key-store.js';
import {registerPersonalApiKeys} from '../api/src/reader/api-keys.js';
import {registerReaderAccounts} from '../api/src/reader/routes.js';
import {registerManage} from '../api/src/manage/routes.js';
import {registerChannelAdmin} from '../api/src/channel-admin.js';
import {mysqlVideoRefreshStore,registerVideoRefresh} from '../api/src/video-refresh.js';
import { createRequire } from 'node:module';
import { registerDrainGuard, trackResponses } from './inflight.js';
import { setTimeout as delay } from 'node:timers/promises';
import { buildApp } from '../api/src/app.js';
import { registerOps } from '../api/src/ops/index.js';
import { registerWebsub } from '../api/src/websub.js';
import { registerUiProxy } from '../api/src/ui-proxy.js';
import { homeChecks, readinessProbe, runtimeLiveness, withDeadline, type RuntimeChecks } from './readiness.js';
import {frontendDatabases} from '../api/src/db/frontend.js';
import {publicScriptManifest} from '../api/src/public-html.js';
import {THEME_SCRIPT} from '../shared/public-render-contract.js';
import {fileURLToPath} from 'node:url';
import {loadUnavailableAssets} from '../api/src/ui-unavailable.js';
import {analyticsTransportEnabled} from '../shared/analytics-runtime.js';

const databases=frontendDatabases(process.env);
const apiKeys=databases.state?mysqlApiKeyStore(databases.state):null;
const apiKeysReady=apiKeys?await apiKeys.ready():false;
const trends=configuredTrends();
const app = buildApp({trends,sitemapWarmup:true,homeWarmup:true,publicApi:{internalLimit:7200,keys:apiKeysReady?apiKeys:null}});
if(apiKeys)app.addHook('onClose',()=>apiKeys.close());
const auth=await registerAuth(app,{databaseUrl:databases.auth,env:{...process.env,DATABASE_URL:databases.auth}});
await registerTrendRequests(app,auth,trends);
await registerReaderAccounts(app,auth,{databaseUrl:databases.auth});
await registerPersonalApiKeys(app,auth,{store:apiKeysReady?apiKeys:null});
await registerManage(app,auth,{stateUrl:databases.state,reportsUrl:databases.reports});
await registerChannelAdmin(app,auth,{stateUrl:databases.state});
await registerVideoRefresh(app,auth,process.env.TS_VIDEO_REFRESH_ENABLED==='true'&&auth.enabled&&databases.state&&databases.reports?mysqlVideoRefreshStore(databases.state,databases.reports):null);
let stopping = false;
const active = trackResponses(app);
const { monitorMemory } = createRequire(import.meta.url)('./memory.cjs');
const stopMonitoring = monitorMemory('gateway', () => ({ activeResponses: active.size }));
app.addHook('onClose', async () => { stopMonitoring(); });
registerDrainGuard(app, () => stopping);
await registerOps(app,{auth,onRankingDisplayChanged:()=>app.keywordRankingChanged()});
await registerWebsub(app,{databaseUrl:databases.state});
const uiOrigin = process.env.UI_ORIGIN ?? 'http://127.0.0.1:3100';
const assets=await publicScriptManifest(fileURLToPath(new URL('../web/.next/standalone/web/.next/static/',import.meta.url)));
const unavailable=await loadUnavailableAssets(new URL('../web/.next/standalone/web/public/errors/',import.meta.url));
await registerUiProxy(app, { origin: uiOrigin,dashboardPort:process.env.TS_LOCAL_DASHBOARD==='1'?3101:undefined,htmlSecurity:{assets,themeScript:THEME_SCRIPT,...unavailable,analytics:analyticsTransportEnabled(process.env)} });
let readinessChecks: RuntimeChecks = { api: 'unchecked', ui: 'unchecked', security: 'unchecked' };
let apiSeenReady = false;
const ready = readinessProbe(async () => {
  const [api, ui] = await Promise.allSettled([
    app.inject({ method: 'GET', url: '/ready' }),
    // The API check is bounded by the reader acquire and statement deadlines.
    withDeadline(app.inject({method:'GET',url:'/about'}), 4000),
  ]);
  const uiReady = ui.status === 'fulfilled' && ui.value.statusCode === 200;
  const csp = ui.status === 'fulfilled' ? ui.value.headers['content-security-policy'] : undefined;
  readinessChecks = { api: api.status === 'fulfilled' && api.value.statusCode === 200 ? 'ready' : 'unavailable',
    ui: uiReady ? 'ready' : 'unavailable', security: typeof csp === 'string' && csp.includes("'strict-dynamic'") ? 'ready' : 'unavailable' };
  if (readinessChecks.api === 'ready') apiSeenReady = true;
  return Object.values(readinessChecks).every(state => state === 'ready');
});
let homeState={homepage:'unchecked',homeData:'unchecked'};
const homeReady=readinessProbe(async()=>{
  const check=(url:string)=>withDeadline(app.inject({method:'GET',url,remoteAddress:'127.0.0.1',
    headers:{accept:url==='/'?'text/html':'application/json','accept-encoding':'identity'}}),5000)
    .catch(()=>({statusCode:503,body:''}));
  const [page,report]=await Promise.all([check('/'),check('/api/v1/home')]);
  homeState=homeChecks(page,report,!!trends&&process.env.DATASET_KIND!=='fixture');
  return homeState.homepage==='ready'&&homeState.homeData==='ready';
});
app.get('/runtime/ready', async (_request, reply) => {
  reply.header('Cache-Control', 'no-store');
  if (stopping) return reply.code(503).send({ status: 'unavailable', checks: { lifecycle: 'stopping' } });
  const [basic,home]=await Promise.all([ready(),homeReady()]);
  const checks={...readinessChecks,...homeState};
  return basic&&home?{status:'ready',checks}:reply.code(503).send({status:'unavailable',checks});
});
// Container healthcheck: keeps a running web task when only its data source is degraded.
app.get('/runtime/live', async (_request, reply) => {
  reply.header('Cache-Control', 'no-store');
  if (stopping) return reply.code(503).send({ status: 'unavailable', checks: { lifecycle: 'stopping' } });
  // Never wait on the data source for longer than the healthcheck allows: refresh in
  // the background and judge the last completed check.
  const wait = new AbortController();
  await Promise.race([ready(), delay(1500, undefined, { signal: wait.signal }).catch(() => undefined)]).finally(() => wait.abort());
  const { live, checks } = runtimeLiveness(readinessChecks, apiSeenReady);
  return live ? { status: 'live', checks } : reply.code(503).send({ status: 'unavailable', checks });
});
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, async () => {
  if (stopping) return;
  stopping = true;
  const force = setTimeout(() => process.exit(1), 25000).unref();
  try {
    // Allow in-flight Next renders to finish their loopback API calls first.
    const deadline = Date.now() + 20000;
    while (active.size && Date.now() < deadline) await delay(50);
    await app.close(); clearTimeout(force); process.exit(0);
  } catch { process.exit(1); }
});
await app.listen({ host: '0.0.0.0', port: Number(process.env.PORT ?? 8000) });
