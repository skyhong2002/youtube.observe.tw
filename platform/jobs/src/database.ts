import {verifyWorkerGrants} from '../../shared/worker-grants.js';
import {workerSchema,assertWorkerEndpoint} from '../../shared/worker-schema.js';
import {bindFacadeTables} from '../../shared/physical-tables.js';
import mysql, { type Connection, type RowDataPacket } from 'mysql2/promise';
import { createHash } from 'node:crypto';
import { assertLocalDatabase } from './policy.js';
import { workflowShutdownSignal } from '../../shared/shutdown.js';
export async function connectDatabase(env: NodeJS.ProcessEnv): Promise<Connection> {
  const host = env.DB_HOST ?? '127.0.0.1';
  const database = env.DB_DATABASE ?? 'youtube_board_rewrite';
  const facade=workerSchema(env);
  if(database.startsWith('youtube_board_ts_worker')&&!facade)throw new Error('Worker facade requires explicit schema mapping mode');
  if(facade)assertWorkerEndpoint(env,host);
  if(facade&&env.APP_ENV!=='production'){if(!['127.0.0.1','localhost','db','mariadb'].includes(host)||!database.endsWith('_rewrite'))throw new Error('Local worker facade requires isolated loopback *_rewrite schema');}
  else assertLocalDatabase(host, database, env.APP_ENV ?? '');
  const db = await mysql.createConnection({ host, database, port: Number(env.DB_PORT ?? 23306), user: env.DB_USERNAME ?? 'youtube_rewrite', password: env.DB_PASSWORD, charset: 'utf8mb4_bin', timezone: 'Z', dateStrings: true, supportBigNumbers: true, bigNumberStrings: true, multipleStatements: false });
  try { await db.query("SET SESSION sql_mode = CONCAT_WS(',', NULLIF(@@sql_mode,''), 'STRICT_ALL_TABLES')"); if(facade){await verifyWorkerGrants(db,facade,env.DB_USERNAME??'youtube_rewrite');await bindFacadeTables(db,facade.facade,facade.mapping);} return db; }
  catch (error) { await db.end(); throw error; }
}
/** All job writes use this connection: losing ownership also invalidates the writer connection. */
export async function withWriterLock<T>(db: Connection, job: string, work: (assertOwnership: () => Promise<void>) => Promise<T>, wait = false): Promise<T> {
  const key = 'yt-ts-' + createHash('sha256').update(job).digest('hex').slice(0, 48);
  // The single server-side wait and initial ownership check share one client
  // deadline. A timed-out query may still be in flight, so discard its session.
  const deadline = wait ? performance.now() + 2000 : undefined;
  const query = async (sql: string, until?: number) => {
    if (until === undefined) return db.query<RowDataPacket[]>(sql, [key]);
    const timeout = Math.ceil(until - performance.now());
    if (timeout <= 0) throw new Error('Writer acquisition deadline exceeded');
    try { return await db.query<RowDataPacket[]>({ sql, timeout }, [key]); }
    catch (error) { db.destroy(); throw error; }
  };
  if (wait) workflowShutdownSignal().throwIfAborted();
  const [rows] = await query(wait ? 'SELECT GET_LOCK(?, 1) AS acquired' : 'SELECT GET_LOCK(?, 0) AS acquired', deadline);
  if (wait && ![0, 1, '0', '1'].includes(rows[0]?.acquired)) throw new Error('Writer lock acquisition failed');
  if (Number(rows[0]?.acquired) !== 1) throw new Error('Another TypeScript writer holds this workflow');
  const assertOwnership = async (until?: number) => {
    workflowShutdownSignal().throwIfAborted();
    const [owners] = await query('SELECT IS_USED_LOCK(?) = CONNECTION_ID() AS owned', until);
    if (Number(owners[0]?.owned) !== 1) throw new Error('Writer ownership lost');
  };
  try {
    if (deadline !== undefined) {
      await assertOwnership(deadline);
      workflowShutdownSignal().throwIfAborted();
      if (performance.now() >= deadline) throw new Error('Writer acquisition deadline exceeded');
    }
    return await work(() => assertOwnership());
  }
  finally { await db.query('SELECT RELEASE_LOCK(?)', [key]).catch(() => undefined); }
}
