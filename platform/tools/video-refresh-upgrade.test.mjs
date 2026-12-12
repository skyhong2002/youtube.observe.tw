import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planVideoRefresh,executeVideoRefresh,grantsBefore,withReleasedOutsideMain} from './video-refresh-upgrade.mjs';
import {planFrontend} from './frontend-schema.mjs';
import {planWorker} from './worker-schema.mjs';
const env={FRONTEND_ACCOUNT_HOST:'10.0.1.0/255.255.255.0',WORKER_ACCOUNT_HOST:'10.0.1.0/255.255.255.0',FRONTEND_BOOTSTRAP_URL:'mock'};
const W="TO 'youtube_ts_w_youtube_source'@'10.0.1.0/255.255.255.0'";
test('plan adds one table with web SELECT/INSERT/UPDATE, one worker facade view and worker SELECT/UPDATE only',async()=>{
 const p=await planVideoRefresh(env);
 assert.equal(p.facade,'youtube_board_ts_worker_youtube_source');assert.match(p.ddl,/^CREATE TABLE IF NOT EXISTS ts_video_refresh_requests \(/);
 assert.deepEqual(p.stateGrants,["GRANT SELECT ON `youtube_board_ts`.`ts_video_refresh_requests` TO 'youtube_ts_state'@'10.0.1.0/255.255.255.0'","GRANT INSERT,UPDATE ON `youtube_board_ts`.`ts_video_refresh_requests` TO 'youtube_ts_state'@'10.0.1.0/255.255.255.0'"]);
 assert.deepEqual(p.views,["CREATE ALGORITHM=MERGE SQL SECURITY INVOKER VIEW `youtube_board_ts_worker_youtube_source`.`ts_video_refresh_requests` AS SELECT * FROM `youtube_board_ts`.`ts_video_refresh_requests`"]);
 assert.deepEqual(p.workerGrants.sort(),["GRANT SELECT,UPDATE ON `youtube_board_ts`.`ts_video_refresh_requests` "+W,"GRANT SELECT,UPDATE,SHOW VIEW ON `youtube_board_ts_worker_youtube_source`.`ts_video_refresh_requests` "+W].sort());
});
test('the worker grants before the upgrade are the planned set minus the queue table only',()=>{
 const planned=planWorker({...env,WORKER_BATCH:'youtube-source'}).grants,before=grantsBefore(planned);
 assert.equal(planned.length-before.length,2);assert.ok(!before.some(g=>g.includes('ts_video_refresh_requests')));
});
test('missing connection input, bad phase or a changed plan fail before any database connection',async()=>{
 let called=false;const plan=await planVideoRefresh(env);
 await assert.rejects(executeVideoRefresh(plan,{...env,FRONTEND_BOOTSTRAP_URL:''},'prepare',async()=>{called=true;}),/EXPLICIT_UPGRADE/);
 await assert.rejects(executeVideoRefresh(plan,env,'all',async()=>{called=true;}),/INVALID_PHASE/);
 await assert.rejects(executeVideoRefresh({...plan,sha256:'0'.repeat(64)},env,'prepare',async()=>{called=true;}),/PLAN_CHANGED/);
 assert.equal(called,false);
});
test('prepare refuses an existing table or view; worker phase refuses to grant before prepare',async()=>{
 const plan=await planVideoRefresh(env);
 for(const [phase,rows,error]of [
  ['prepare',[{TABLE_SCHEMA:'youtube_board_ts',TABLE_NAME:'ts_video_refresh_requests',TABLE_TYPE:'BASE TABLE'}],/ALREADY_EXIST/],
  ['prepare',[{TABLE_SCHEMA:'youtube_board_ts_worker_youtube_source',TABLE_NAME:'ts_video_refresh_requests',TABLE_TYPE:'VIEW'}],/ALREADY_EXIST/],
  ['worker',[],/PREPARE_REQUIRED/],
  ['worker',[{TABLE_SCHEMA:'youtube_board_ts',TABLE_NAME:'ts_video_refresh_requests',TABLE_TYPE:'BASE TABLE'}],/PREPARE_REQUIRED/],
 ]){
  const sent=[];let ended=false;
  const db={query:async sql=>{sent.push(sql);return [[{ok:1}]];},execute:async sql=>{sent.push(sql);return [rows];},end:async()=>{ended=true;}};
  await assert.rejects(executeVideoRefresh(plan,env,phase,async()=>db),error);
  assert.ok(ended);assert.ok(!sent.some(s=>/^(?:GRANT|CREATE)/.test(s)));
 }
});
test('the exact web grant checks also expect the grants of features released outside main, and nothing else',async()=>{
 const base=await planFrontend(env),expected=withReleasedOutsideMain(base);
 assert.deepEqual(expected.grants.slice(base.grants.length),[
  "GRANT SELECT ON `youtube_board_ts`.`ts_position_keyword_days` TO 'youtube_ts_report'@'10.0.1.0/255.255.255.0'",
  "GRANT SELECT ON `youtube_board_ts`.`ts_live_priority_requests` TO 'youtube_ts_state'@'10.0.1.0/255.255.255.0'",
  "GRANT INSERT,UPDATE ON `youtube_board_ts`.`ts_live_priority_requests` TO 'youtube_ts_state'@'10.0.1.0/255.255.255.0'",
 ]);
 assert.deepEqual(expected.grants.slice(0,base.grants.length),base.grants);
});
