import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import mysql from 'mysql2/promise';
import {planFrontend,verifyGrants} from './frontend-schema.mjs';
import {planWorker} from './worker-schema.mjs';
import {verifyFacadeTable} from '../shared/physical-tables.ts';
export const table='ts_video_refresh_requests';
const batch='youtube-source',mentions=statement=>statement.includes('`'+table+'`');
const grantPattern=/^GRANT (.+?) ON `([a-z0-9_]+)`\.`([a-z0-9_]+)` TO (.+)$/;
/** Web grants production already holds for features released outside main (position keywords on
 * 2026-11-22, live priority on 2026-11-27). The exact grant checks expect exactly these on top of the
 * main plan, before and after; this upgrade never creates or revokes them. */
export const RELEASED_OUTSIDE_MAIN=Object.freeze([['reportUser','SELECT','ts_position_keyword_days'],['stateUser','SELECT','ts_live_priority_requests'],['stateUser','INSERT,UPDATE','ts_live_priority_requests']]);
export const withReleasedOutsideMain=frontend=>({...frontend,grants:[...frontend.grants,...RELEASED_OUTSIDE_MAIN.map(([user,rights,name])=>`GRANT ${rights} ON \`${frontend.target}\`.\`${name}\` TO '${frontend[user]}'@'${frontend.accountHost}'`)]});
/** The youtube-source worker's grants before this feature: the planned set without the new table. */
export const grantsBefore=grants=>grants.filter(statement=>!mentions(statement));
/** Add the administrator video-refresh queue (「手動加入抓取排程」) in two verified steps.
 * prepare: the table, the youtube-source worker facade view and the web's own-state SELECT/INSERT/UPDATE
 *   (the running worker's grants stay unchanged, so the current worker keeps connecting).
 * worker: the worker's SELECT/UPDATE on the queue, applied together with the worker image that reads it —
 *   the worker verifies its exact grants and every facade table on each connection, so the new image
 *   cannot start before this phase and the old image cannot keep running after it. TS_VIDEO_REFRESH_ENABLED
 *   does not change that.
 * No source DDL, data changes, user creation, password rotation or downgrade/drop operations. */
export async function planVideoRefresh(env){
 const frontend=await planFrontend(env),worker=planWorker({...env,WORKER_BATCH:batch});
 const ddl=(await readFile(new URL('../jobs/migrations/025_video_refresh_requests.sql',import.meta.url),'utf8')).replace(/^\s*--[^\n]*$/gm,'').trim().replace(/;$/,'');
 if(!ddl.startsWith(`CREATE TABLE IF NOT EXISTS ${table} (`)||ddl.includes(';')||/`|\b(?:DEFINER|INSERT|UPDATE|DELETE|SELECT|DROP|GRANT|REFERENCES|VIEW)\b/i.test(ddl))throw Error('INVALID_VIDEO_REFRESH_MIGRATION');
 const stateGrants=frontend.grants.filter(mentions);
 if(stateGrants.length!==2||!stateGrants[0].startsWith('GRANT SELECT ON ')||!stateGrants[1].startsWith('GRANT INSERT,UPDATE ON ')||!stateGrants.every(g=>g.includes(`'${frontend.stateUser}'@`)&&!g.includes(`'${frontend.reportUser}'@`)))throw Error('INVALID_VIDEO_REFRESH_STATE_GRANT');
 const views=worker.views.filter(v=>v.includes('`.`'+table+'` AS SELECT'));
 if(views.length!==1)throw Error('INVALID_VIDEO_REFRESH_WORKER_VIEWS');
 const workerGrants=worker.grants.filter(mentions);
 if(workerGrants.length!==2||workerGrants.some(g=>{const m=grantPattern.exec(g);return !m||m[3]!==table||m[1].split(',').some(r=>!['SELECT','UPDATE','SHOW VIEW'].includes(r));}))throw Error('INVALID_VIDEO_REFRESH_WORKER_GRANTS');
 const plan={target:frontend.target,facade:worker.facade,workerUser:worker.user,workerHost:worker.host,stateUser:frontend.stateUser,ddl,views,stateGrants,workerGrants,mapping:worker.mapping[table]};
 return {...plan,sha256:createHash('sha256').update(JSON.stringify(plan)).digest('hex')};
}
const workerSet=(worker,grants)=>({reportUser:worker.user,stateUser:worker.user,accountHost:worker.host,grants});
export async function executeVideoRefresh(plan,env,phase,connect=mysql.createConnection){
 if(!['prepare','worker'].includes(phase))throw Error('INVALID_PHASE');
 if(!env.FRONTEND_BOOTSTRAP_URL)throw Error('EXPLICIT_UPGRADE_INPUTS_REQUIRED');
 const expected=await planVideoRefresh(env);if(expected.sha256!==plan.sha256)throw Error('PLAN_CHANGED');plan=expected;
 const frontend=withReleasedOutsideMain(await planFrontend(env)),worker=planWorker({...env,WORKER_BATCH:batch});
 const frontendBefore={...frontend,grants:frontend.grants.filter(s=>!mentions(s))},workerBefore=workerSet(worker,grantsBefore(worker.grants)),workerAfter=workerSet(worker,worker.grants);
 const db=await connect({uri:env.FRONTEND_BOOTSTRAP_URL,multipleStatements:false,connectTimeout:5000});let mutationStarted=false,locked=false;
 try{
  const [locks]=await db.query("SELECT GET_LOCK('youtube-board-video-refresh-upgrade',0) AS ok");if(Number(locks[0]?.ok)!==1)throw Error('UPGRADE_LOCK_UNAVAILABLE');locked=true;
  const [tables]=await db.execute('SELECT TABLE_SCHEMA,TABLE_NAME,TABLE_TYPE FROM information_schema.TABLES WHERE TABLE_NAME=? AND TABLE_SCHEMA IN (?,?)',[table,plan.target,plan.facade]);
  if(phase==='prepare'){
   if(tables.length)throw Error('VIDEO_REFRESH_REQUESTS_ALREADY_EXIST_VERIFY_MANUALLY');
   await verifyGrants(db,frontendBefore);await verifyGrants(db,workerBefore);
   mutationStarted=true;await db.query('USE `'+plan.target+'`');await db.query(plan.ddl);
   await db.query('SELECT id,request_id,video_id,actor,status,requested_at,expires_at,finished_at,views,active_video_id FROM ts_video_refresh_requests LIMIT 0');
   for(const view of plan.views)await db.query(view);
   await verifyFacadeTable(db,plan.facade,table,plan.mapping);
   for(const grant of plan.stateGrants)await db.query(grant);
   await verifyGrants(db,frontend);await verifyGrants(db,workerBefore);
   return {phase,target:plan.target,facade:plan.facade,table,views:1,stateGrants:'SELECT,INSERT,UPDATE',workerGrants:'unchanged',sourceWrites:0,sourceDdl:0,planSha256:plan.sha256};
  }
  if(!tables.some(r=>r.TABLE_SCHEMA===plan.target&&r.TABLE_TYPE==='BASE TABLE')||!tables.some(r=>r.TABLE_SCHEMA===plan.facade&&r.TABLE_TYPE==='VIEW'))throw Error('VIDEO_REFRESH_PREPARE_REQUIRED');
  await verifyFacadeTable(db,plan.facade,table,plan.mapping);
  await verifyGrants(db,frontend);await verifyGrants(db,workerBefore);
  mutationStarted=true;for(const grant of plan.workerGrants)await db.query(grant);await verifyGrants(db,workerAfter);
  return {phase,facade:plan.facade,table,workerUser:plan.workerUser,workerGrants:plan.workerGrants.length,sourceWrites:0,sourceDdl:0,planSha256:plan.sha256};
 }catch(error){const e=new Error(error instanceof Error&&/^[A-Z0-9_]{1,80}$/.test(error.message)?error.message:'VIDEO_REFRESH_UPGRADE_FAILED');e.partial=mutationStarted;throw e;}
 finally{if(locked)await db.query("SELECT RELEASE_LOCK('youtube-board-video-refresh-upgrade')").catch(()=>{});await db.end();}
}
async function main(){
 const args=process.argv.slice(2),phase=args.find(a=>a.startsWith('--phase='))?.slice(8);
 if(args.some(a=>!['--execute','--dry-run'].includes(a)&&!/^--phase=(?:prepare|worker)$/.test(a))||new Set(args).size!==args.length||(args.includes('--execute')&&!phase))throw Error('INVALID_ARGUMENTS');
 const plan=await planVideoRefresh(process.env);
 console.log(JSON.stringify(args.includes('--execute')?await executeVideoRefresh(plan,process.env,phase):{mode:'dry-run',target:plan.target,facade:plan.facade,table,stateGrants:plan.stateGrants,workerGrants:plan.workerGrants,views:plan.views,sourceWrites:0,sourceDdl:0,planSha256:plan.sha256}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error(JSON.stringify({error:e instanceof Error&&/^[A-Z0-9_]{1,80}$/.test(e.message)?e.message:'VIDEO_REFRESH_UPGRADE_FAILED',partial:!!e.partial}));process.exitCode=1;});
