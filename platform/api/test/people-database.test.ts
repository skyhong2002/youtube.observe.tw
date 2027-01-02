import {createReader} from '../src/db/client.js';
import {enrichPublicMedia} from '../src/reports/media.js';
import {peopleReader} from '../src/video-detail-reader.js';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';
import mysql,{type ResultSetHeader} from 'mysql2/promise';
import {createHash,randomUUID} from 'node:crypto';
import {assertTestDatabaseUrl} from '../../shared/test-database.js';
import {aiBusinessKey} from '../../shared/ai-business-key.js';
import {buildApp} from '../src/app.js';

const url=process.env.TEST_DATABASE_URL?assertTestDatabaseUrl(process.env.TEST_DATABASE_URL):undefined;
describe.skipIf(!url)('published person reports through Fastify and MariaDB',() => {
    const token=randomUUID().slice(0,8), videoId='p'+token+'X1', name='測試人物'+token;
    const app=buildApp({databaseUrl:url,dataset:'fixture'});
    const stamp='2026-12-13 23:05:00', date='2080-04-03', query='?date='+date+'&days=3';
    const channelIds:number[]=[], runs:string[]=[];
    const title=name+'表現亮眼', event={事件:'演講',人物:[name],videoId:[videoId],陣營:'國民黨',角度:'偏台灣',
        人物評價:[{人物:name,videoId,態度:'正面',信心:'中',原文:title,判斷依據:'標題肯定',版本:'title-tone-v1',標題雜湊:createHash('sha256').update(title).digest('base64url')}]};
    let db:mysql.Connection, pk:number;
    async function day(id:number, date:string, payload:unknown, status?:string){
        const key={date_from:date+' 00:00:00',date_to:date+' 23:59:59',data_type:'oneday',user_token:'CLI',u_id:id};
        const result=JSON.stringify(payload);
        const [insert]=await db.execute<ResultSetHeader>('INSERT INTO urt_channel_ai(u_id,ctime,mtime,data_type,date_from,date_to,user_token,ai_type,result_json) VALUES (?,?,?,?,?,?,?,?,?)',
            [id,stamp,stamp,key.data_type,key.date_from,key.date_to,key.user_token,'fixture',result]);
        if (status) {
            const run=createHash('sha256').update(randomUUID()).digest('hex');
            runs.push(run);
            await db.execute('INSERT INTO ts_ai_runs(run_id,workflow,business_key_sha256,input_sha256,input_json,status,result_json,target_pk,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
                [run,'ai.channel',aiBusinessKey('urt_channel_ai',key),'b'.repeat(64),'{}',status,result,insert.insertId,stamp,stamp]);
        }
        return insert.insertId;
    }
    beforeAll(async () => {
        db=await mysql.createConnection(url!);
        for (let i=0;i<6;i++){
            const [r]=await db.execute<ResultSetHeader>('INSERT INTO urt_channel(ctime,youtube_id,title)VALUES(?,?,?)',[stamp,'UCPeople'+token+i,'測試新聞'+i]);
            channelIds.push(r.insertId);
        }
        await db.execute('INSERT INTO urt_video(ctime,u_id,id,publishedAt,channelId,title,thumbnails,channelTitle,playlistId,position,videoId,description)VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
            [stamp,channelIds[0],videoId,stamp,'UCPeople'+token+'0',title,'','測試新聞0','PLfixture',0,videoId,'測試']);
        await day(channelIds[0],date,[{...event,事件:'舊版本'}]);
        pk=await day(channelIds[0],date,{events:[event]},'published');
        await day(channelIds[0],'2080-04-02',[event]);
        await day(channelIds[0],'2080-04-02',[event],'validated');
        await day(channelIds[0],'2080-04-01',{});
        await day(channelIds[1],date,[{...event,事件:'無影片核對'}]);
        // Exercise the second publication batch without using unrelated fixture rows.
        const values = channelIds.flatMap((id,i) => Array.from({length:68},(_,d)=>{
            const dt=new Date(Date.UTC(2080,0,1+d)).toISOString().slice(0,10);
            return [id,stamp,'oneday',dt+' 00:00:00',dt+' 23:59:59','CLI','fixture',JSON.stringify([{事件:'測試議題'+i,人物:[name]}])];
        }));
        await db.query('INSERT INTO urt_channel_ai(u_id,ctime,data_type,date_from,date_to,user_token,ai_type,result_json) VALUES ?',[values]);
    });
    afterAll(async () => {
        await app.close();
        if (!db) return;
        for(const run of runs) await db.execute('DELETE FROM ts_ai_runs WHERE run_id=?',[run]);
        for(const id of channelIds) {
            await db.execute('DELETE FROM urt_channel_ai WHERE u_id=?',[id]);
            await db.execute('DELETE FROM urt_video WHERE u_id=? AND BINARY videoId=BINARY ?',[id,videoId]);
            await db.execute('DELETE FROM urt_channel WHERE u_id=?',[id]);
        }
        await db.end();
    });
    async function get(path:string) {
        const response=await app.inject('/api/v1'+path);
        expect(response.statusCode,response.body).toBe(200);
        return response.json().data;
    }
    it('isolates people reads while preserving all four reports and query validation',async()=>{
        expect(assertTestDatabaseUrl(process.env.DATABASE_URL!)).toBe(url);
        const mediaReader=createReader(url);
        const worker=peopleReader(async()=>{throw Error('unexpected fallback');});
        try{
            await expect.poll(()=>worker.ready,{timeout:10000}).toBe(true);
            const q={date,days:'3'},id=channelIds[0]!;
            const cases=[
                ['/people',{kind:'rank',q}],
                ['/people/'+encodeURIComponent(name),{kind:'person',q,name}],
                ['/ai/channel-comparison',{kind:'compare',q}],
                ['/channels/'+id+'/insights',{kind:'channel',q,id}],
            ] as const;
            const results=await Promise.all(cases.map(([,input])=>worker.load(input)));
            for(const [i,[path]] of cases.entries()){
                await enrichPublicMedia(mediaReader,results[i]);
                expect(JSON.parse(JSON.stringify(results[i]))).toEqual(await get(path+query));
            }
            await expect(worker.load({kind:'rank',q:{days:'0'}})).rejects.toThrow('between 1 and 90');
        }finally{await worker.close();await mediaReader.close();}
    },20000);
    it('selects the latest channel source, joins only matching titles and links back to its exact event',async () => {
        const report=await get('/people'+query+'&q='+encodeURIComponent(name));
        expect(report.ranking).toMatchObject([{name,events:2,channels:2,videos:1,tones:{正面:1}}]);
        const person=await get('/people/'+encodeURIComponent(name)+query+'&tone='+encodeURIComponent('正面'));
        expect(person).toMatchObject({events:2,total:1,timeline:[{title:'演講',evidence:[{name,excerpt:title}]}]});
        expect(person.timeline[0].href).toContain('/channels/'+channelIds[0]+'/ai/days?pk='+pk+'&event=');
        expect((await get(person.timeline[0].href)).rows[0].title).toBe('演講');
    });
    it('withholds pending and malformed revisions and exposes aggregate labels with daily gaps',async () => {
        const insights=await get('/channels/'+channelIds[0]+'/insights'+query);
        expect(insights.coverage).toMatchObject({observedDays:1,withheldSources:2});
        expect(insights.trend.map((t:{events:number|null})=>t.events)).toEqual([null,null,1]);
        expect(insights.tones.正面).toBe(1);
        const comparison=await get('/ai/channel-comparison'+query);
        expect(comparison.channels).toContainEqual(expect.objectContaining({channelId:channelIds[0],camps:[{label:'泛藍',events:1,videos:1}]}));
    });
    it('combines more than one batch of reviewed sources without pagination loss',async()=>{
        const ranked=await get('/people?date=2080-03-09&days=69&q='+encodeURIComponent(name));
        expect(ranked.ranking[0]).toMatchObject({name,events:408,channels:6});
    });
});
