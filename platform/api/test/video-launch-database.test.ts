import { randomBytes } from 'node:crypto';
import { MySqlDialect } from 'drizzle-orm/mysql-core';
import mysql, { type Connection, type RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertTestDatabaseUrl } from '../../shared/test-database.js';
import type { Reader } from '../src/db/client.js';
import { loadVideoLaunch } from '../src/reports/video-launch.js';
import { NotFound } from '../src/reports/query.js';

const url = process.env.TEST_DATABASE_URL ? assertTestDatabaseUrl(process.env.TEST_DATABASE_URL) : undefined;
const now = new Date('2026-05-15T00:00:00Z');
describe.skipIf(!url)('video launch on isolated MariaDB MERGE views', () => {
  const prefix = 'launch_' + randomBytes(5).toString('hex') + '_';
  const tables = ['urt_video', 'urt_video_duration', 'urt_video_live', 'urt_video_live_tvbs', 'urt_video_log'];
  const created: string[] = [], views: string[] = [];
  const names = new RegExp('\\b(' + tables.join('|') + ')\\b', 'g');
  const dialect = new MySqlDialect(), calls: ReturnType<typeof dialect.sqlToQuery>[] = [];
  let db: Connection;
  const reader: Reader = {
    async close() {},
    async rows(statement, options) {
      const q = dialect.sqlToQuery(statement);
      q.sql = q.sql.replace(names, table => prefix + 'view_' + table);
      calls.push(q);
      const [rows] = await db.execute('SET STATEMENT max_statement_time=' + (options!.statementMs! / 1000) + ' FOR ' + q.sql, q.params as (string|number)[]);
      return rows as never;
    },
  };
  const seed = (query: string, params: unknown[] = []) => db.query(query.replace(names, t => prefix + t), params);
  const videoFields = 'INSERT INTO urt_video(pk,ctime,u_id,id,publishedAt,channelId,title,thumbnails,channelTitle,playlistId,position,videoId,description,viewCount) ';
  const read = (id: string) => loadVideoLaunch(reader, id, now);
  beforeAll(async () => {
    db = await mysql.createConnection({ uri: url!, dateStrings: true, bigNumberStrings: true, supportBigNumbers: true, timezone: '+08:00' });
    for (const name of tables) {
      await db.query('CREATE TABLE ' + prefix + name + ' LIKE ' + name);
      created.push(prefix + name);
      await db.query('CREATE ALGORITHM=MERGE VIEW ' + prefix + 'view_' + name + ' AS SELECT * FROM ' + prefix + name);
      views.push(prefix + 'view_' + name);
    }
    // Exercise the optimizer on a populated table, with unrelated channels and
    // many more same-channel videos than both discovery limits combined.
    await seed(videoFields + `SELECT seq,'2026-04-30',IF(seq BETWEEN 9800 AND 10200,7,seq%400+100),
      'fixture',IF(seq=10000,'2026-03-30 11:00:00','2026-03-29 11:00:00'),'UCcase','影片','','fixture','',0,
      CONCAT('Num',LPAD(seq,8,'0')),'',987654 FROM seq_1_to_20000`);
    await seed("INSERT INTO urt_video_duration(ctime,videoId,duration) SELECT ctime,videoId,90 FROM urt_video");
    for (const table of ['urt_video_live','urt_video_live_tvbs']) {
      await seed('INSERT INTO ' + table + '(ctime,publishedAt,u_id,videoId) SELECT ctime,publishedAt,u_id,videoId FROM urt_video WHERE pk<=1000');
    }
    await seed(`INSERT INTO urt_video_log(ctime,videoId,themonth,thedata)
      SELECT '2026-03-31',videoId,'2026-03-01',JSON_OBJECT('2026-03-30',JSON_OBJECT('view',pk),'2026-03-31',JSON_OBJECT('view',pk+1)) FROM urt_video`);
    await seed(`INSERT INTO urt_video_log(ctime,videoId,themonth,thedata)
      SELECT '2026-04-30',videoId,'2026-04-01',JSON_OBJECT('2026-04-01',JSON_OBJECT('view',pk+2)) FROM urt_video WHERE u_id=7`);
    const fixtures = [
      ['StartAa0001','2026-03-29 11:00:00',240], ['Startaa0001','2026-03-28 11:00:00',240],
      ['Duplicate01','2026-03-27 11:00:00',240], ['BroadCast01','2026-03-25 11:00:00',240],
      ['BroadCast02','2026-03-25 11:00:00',240], ['BroadCast03','2026-03-25 11:00:00',240],
      ['BroadCast04','2026-03-25 11:00:00',240], ['Missing0001','2026-03-27 11:00:00',null],
      ['LargeLog001','2026-03-29 11:00:00',90], ['LaterFilm01','2026-03-30 11:00:00',240],
    ] as const;
    for (const [i, [id, date, duration]] of fixtures.entries()) {
      await seed(videoFields + "VALUES(?,'2026-04-30',30,'fixture',?,'UCcase',?,'','fixture','',0,?,'',987654)", [30000+i,date,id,id]);
      if (duration) await seed("INSERT INTO urt_video_duration(ctime,videoId,duration) VALUES('2026-04-30',?,?)", [id,duration]);
    }
    await seed("INSERT INTO urt_video_duration(ctime,videoId,duration) VALUES('2026-04-30','Duplicate01',10)");
    await seed(`INSERT INTO urt_video_live_tvbs(ctime,publishedAt,u_id,videoId,actualStartTime,scheduledStartTime,del_flag)
      VALUES('2026-03-25','2026-03-25',30,'BroadCast01','2026-03-30 18:00:00','2026-03-28',NULL),
      ('2026-03-25','2026-03-25',30,'BroadCast02',NULL,'2026-03-28',NULL)`);
    await seed(`INSERT INTO urt_video_live(ctime,publishedAt,u_id,videoId,actualStartTime,del_flag)
      VALUES('2026-03-25','2026-03-25',30,'BroadCast03','2026-03-30 17:00:00',1),
      ('2026-03-25','2026-03-25',30,'BroadCast04','2026-03-30 18:00:00',NULL)`);
    await seed(`INSERT INTO urt_video_log(ctime,videoId,themonth,thedata) VALUES
      ('2026-04-30','StartAa0001','2026-03-01','{"2026-03-30":{"view":0}}'),
      ('2026-04-30','Startaa0001','2026-03-01','{"2026-03-29":{"view":777}}'),
      ('2026-04-30','Missing0001','2026-03-01','{"2026-03-28":{"view":33}}'),
      ('2026-04-30','BroadCast01','2026-03-01','{"2026-03-31":{"view":42},"2026-03-26":{"view":999}}'),
      ('2026-04-30','LargeLog001','2026-03-01',JSON_OBJECT('2026-03-30',JSON_OBJECT('view',688),'padding',REPEAT('x',16384)))`);
    for (const name of created) await db.query('ANALYZE TABLE ' + name);
  }, 30000);
  afterAll(async () => {
    try {
      for (const name of views) await db.query('DROP VIEW ' + name);
      for (const name of created) await db.query('DROP TABLE ' + name);
    } finally { await db?.end(); }
  });
  it('isolates exact IDs, excludes ambiguous duration and later publication, and keeps real zero', async () => {
    const report = await read('StartAa0001');
    expect(report).toMatchObject({ kind:'long', scanned:9, eligible:1, truncated:false });
    expect(report.points[0]).toMatchObject({ target:{ views:0 }, peers:[{ id:'Startaa0001', views:777 }] });
    expect(report.points[1].target).toBeNull();
    expect((await read('Startaa0001')).points[0].target?.views).toBe(777);
    await expect(read('STARTAA0001')).rejects.toBeInstanceOf(NotFound);
  });
  it('separates actual broadcasts, retired streams, missing starts and unknown duration', async () => {
    expect((await read('BroadCast01')).points[0].target).toMatchObject({ date:'2026-03-31', views:42 });
    expect(await read('BroadCast02')).toMatchObject({ kind:'broadcast', reason:'missing-start' });
    expect(await read('BroadCast03')).toMatchObject({ kind:'broadcast', reason:'deleted' });
    expect(await read('BroadCast04')).toMatchObject({ kind:'broadcast', reason:null });
    expect(await read('Duplicate01')).toMatchObject({ reason:'unknown' });
    expect((await read('Missing0001')).points[0].target?.views).toBe(33);
  });
  it('withholds oversized monthly payloads and never guesses from the current total', async () => {
    const report = await read('LargeLog001');
    expect(report.truncated).toBe(true);
    expect(report.points[0].target).toBeNull();
  });
  it('EXPLAIN checks indexed lookup, two channel ranges and one bounded cross-month batch', async () => {
    calls.length = 0;
    const report = await read('Num00010000');
    expect(report).toMatchObject({ kind:'short', scanned:256, eligible:60, truncated:true });
    expect(report.points[0].peers).toHaveLength(60);
    expect(report.points[0].target?.views).toBe(10001);
    expect(report.points[1].target?.views).toBe(10002);
    expect(calls).toHaveLength(3);
    expect(calls[2].params.at(-1)).toBe(122);
    const plans = [];
    for (const q of calls) {
      const [rows] = await db.query<RowDataPacket[]>('EXPLAIN ' + q.sql, q.params);
      plans.push(rows);
      for (const row of rows) {
        if (row.table && !row.table.startsWith('<')) {
          expect(['const','range','ref','eq_ref','system'], JSON.stringify(rows)).toContain(row.type);
        }
      }
    }
    expect(plans[0].some(row => row.key === 'videoId' && row.type === 'const')).toBe(true);
    expect(plans[1].filter(row => row.key === 'u_id' && row.type === 'range')).toHaveLength(2);
    expect(plans[2][0]).toMatchObject({ key:'videoId', type:'range' });
    expect(Number(plans[2][0].rows)).toBeLessThanOrEqual(122);
  });
});
