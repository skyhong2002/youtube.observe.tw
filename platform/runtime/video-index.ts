import { copyFile } from 'node:fs/promises';
import { VIDEO_TEXT_DIGEST_SQL } from '../api/src/reports/video-digest.js';
import { DatabaseSync } from 'node:sqlite';
import { renameSync, rmSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import type { Connection,RowDataPacket } from 'mysql2/promise';
import { indexFile,matchVideo,type IndexMeta } from '../api/src/video-index.js';
import { taipeiSql } from '../api/src/reports/normalize.js';
import { loadDescriptionTemplateProfiles,type DescriptionTemplateProfile } from '../jobs/src/description-templates.js';
import type { VocabularySnapshot } from '../jobs/src/vocabulary.js';
import { MATCH_RULE } from '../shared/youtube-match-policy.js';
import { asciiCaseFold } from '../shared/ascii-case.js';
import { sourceTextFingerprint } from '../shared/video-fingerprint.js';

// A bounded, disposable staging file. The serving file is never opened for writes.
export async function buildVideoIndex(path:string,db:Connection,snapshot:VocabularySnapshot,anchor:Date,
    signal:AbortSignal,progress?:(videos:number)=>void,previous?:string) {
    const file=indexFile(path), staging=file+'.building';
    const until=taipeiSql(anchor), from=taipeiSql(new Date(+anchor-15*86400000));
    rmSync(staging,{force:true});
    if(previous)await copyFile(indexFile(previous),staging);
    const out=new DatabaseSync(staging);
    let closed=false;
    try {
        // Node's defensive SQLite mode rejects journal_mode=OFF. Keep rollback
        // pages in memory only for this private file. A rebuild starts empty,
        // so a single transaction avoids rewriting the term tree every 250 rows.
        out.exec(`PRAGMA journal_mode=MEMORY; PRAGMA cache_size=${previous?-16384:-65536}; PRAGMA max_page_count=524288;`);
        if(previous){
            if(out.prepare('SELECT version FROM metadata').get()?.version!==snapshot.id)throw Error('Wrong base index');
            out.exec('DELETE FROM metadata; CREATE TEMP TABLE seen(pk INTEGER PRIMARY KEY)');
        }else out.exec(`
            BEGIN;
            CREATE TABLE metadata(version TEXT, "from" TEXT, until TEXT, matchedAt TEXT, videos INTEGER, rule TEXT);
            CREATE TABLE videos(pk INTEGER PRIMARY KEY, id TEXT, channel INTEGER, digest TEXT, profile TEXT, hits TEXT,published TEXT,views INTEGER,name TEXT,youtube TEXT);
            CREATE TABLE terms(term TEXT,pk INTEGER,title INTEGER,PRIMARY KEY(term,pk)) WITHOUT ROWID;`);
        const insert=out.prepare('INSERT OR REPLACE INTO videos VALUES(?,?,?,?,?,?,?,?,?,?)');
        const seen=previous?out.prepare('INSERT INTO seen VALUES(?)'):null;
        const find=out.prepare('SELECT id,channel,digest,hits FROM videos WHERE pk=?');
        const unlink=out.prepare('DELETE FROM terms WHERE term=? AND pk=?');
        const refresh=out.prepare('UPDATE videos SET published=?,views=?,name=?,youtube=? WHERE pk=? AND (published<>? OR views IS NOT ? OR name<>? OR youtube<>?)');
        function discard(pk:number,hits:string){
            for(const term of new Set((JSON.parse(hits) as [string,number,number,string][]).map(hit=>asciiCaseFold(hit[3]))))unlink.run(term,pk);
        }
        const link=out.prepare('INSERT INTO terms VALUES(?,?,?)');
        const profiles=new Map<number,DescriptionTemplateProfile>();
        let before=until, pk=0, videos=0;
        for (;;) {
            signal.throwIfAborted();
            const limit=previous?1000:250;
            const [rows]=await db.query<RowDataPacket[]>(`SELECT v.pk,v.u_id,v.videoId,v.publishedAt,v.viewCount,
                LEFT(v.channelTitle,256) name,LEFT(v.channelId,128) youtube,
                ${previous?VIDEO_TEXT_DIGEST_SQL+' AS digest':'LEFT(v.title,1001) title, LEFT(v.description,20001) description'}
                FROM urt_video v WHERE v.publishedAt>=? AND (v.publishedAt<? OR (v.publishedAt=? AND v.pk<?))
                AND NOT EXISTS (SELECT 1 FROM urt_video newer WHERE newer.videoId=v.videoId AND BINARY newer.videoId=BINARY v.videoId AND newer.pk>v.pk)
                ORDER BY v.publishedAt DESC,v.pk DESC LIMIT ${limit}`,[from,before,before,pk]);
            if (!rows.length) break;
            if (videos+rows.length>200000) throw Error('Video index exceeds row budget');
            const changed:RowDataPacket[]=[];
            const attrs=(r:RowDataPacket)=>[r.publishedAt,r.viewCount==null?null:Number(r.viewCount),r.name??'',r.youtube??''];
            if(previous){
                out.exec('BEGIN');
                for(const row of rows){
                    const pk=Number(row.pk),old=find.get(pk);
                    seen!.run(pk);
                    if(old&&old.digest===row.digest&&old.channel===Number(row.u_id)&&old.id===row.videoId){
                        const values=attrs(row);
                        refresh.run(...values,pk,...values);videos++;
                    }else{
                        if(old)discard(pk,String(old.hits));
                        changed.push(row);
                    }
                }
                out.exec('COMMIT');
                for(let pos=0;pos<changed.length;pos+=250){
                    const group=changed.slice(pos,pos+250);
                    const [sources]=await db.query<RowDataPacket[]>('SELECT pk,LEFT(title,1001) title,LEFT(description,20001) description FROM urt_video WHERE pk IN (?)',[group.map(r=>r.pk)]);
                    const byPK=new Map(sources.map(r=>[Number(r.pk),r]));
                    for(const row of group){
                        const source=byPK.get(Number(row.pk));
                        if(!source||sourceTextFingerprint(source.title??'',source.description??'')!==row.digest)throw Error('Source changed mid-pass');
                        Object.assign(row,source);
                    }
                }
            }else changed.push(...rows);
            const missing=changed.map(r=>Number(r.u_id)).filter(id=>!profiles.has(id));
            for(const [id,result] of await loadDescriptionTemplateProfiles(db,missing,until)) {
                if(!result.profile || profiles.size>=6000) throw Error('Video profile unavailable');
                profiles.set(id,result.profile);
            }
            if(previous)out.exec('BEGIN');
            for (const row of changed) {
                const video={pk:Number(row.pk),channelId:Number(row.u_id),videoId:row.videoId,title:row.title??'',description:row.description??''};
                if(!Number.isSafeInteger(video.pk)||video.pk<1||!/^[a-zA-Z0-9_-]{11}$/.test(video.videoId)
                    ||video.title.length>1000||video.description.length>20000) throw Error('Invalid video source');
                const profile=profiles.get(video.channelId)!;
                const hits=matchVideo(video,snapshot,profile);
                insert.run(video.pk,video.videoId,video.channelId,sourceTextFingerprint(video.title,video.description),profile.digest,JSON.stringify(hits),...attrs(row));
                const terms=new Map<string,number>();
                for(const hit of hits){
                    const term=asciiCaseFold(hit[3]);
                    if(!terms.has(term))terms.set(term,hit[0]==='title'?1:0);
                }
                for(const [term,title] of terms)link.run(term,video.pk,title);
                videos++;
            }
            if(previous)out.exec('COMMIT');
            const last=rows.at(-1)!;
            before=last.publishedAt;
            pk=Number(last.pk);
            if(videos%10000===0) progress?.(videos);
            if(rows.length<limit) break;
            await delay(25,undefined,{signal});
        }
        signal.throwIfAborted();
        if(!videos) throw Error('Empty video source');
        if(previous){
            const removed=out.prepare('SELECT pk,hits FROM videos WHERE pk NOT IN (SELECT pk FROM seen) LIMIT 10001').all();
            if(removed.length>10000)throw Error('Unexpected source loss');
            const remove=out.prepare('DELETE FROM videos WHERE pk=?');
            for(let i=0;i<removed.length;i+=100){
                out.exec('BEGIN');
                for(const row of removed.slice(i,i+100)){
                    discard(Number(row.pk),String(row.hits));
                    remove.run(Number(row.pk));
                }
                out.exec('COMMIT');
            }
        }
        if(out.prepare('SELECT COUNT(*) n FROM videos').get()?.n!==videos)throw Error('Index row mismatch');
        const meta:IndexMeta={version:snapshot.id,from,until,matchedAt:new Date().toISOString(),videos,rule:MATCH_RULE};
        out.prepare('INSERT INTO metadata VALUES(?,?,?,?,?,?)').run(meta.version,from,until,meta.matchedAt,videos,MATCH_RULE);
        if(!previous)out.exec('COMMIT');
        if(out.prepare('PRAGMA quick_check').get()?.quick_check!=='ok') throw Error('Video index verification failed');
        out.close();
        closed=true;
        renameSync(staging,file);
        return meta;
    } finally {
        if(!closed) out.close();
        rmSync(staging,{force:true});
    }
}
