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
    signal:AbortSignal,progress?:(videos:number)=>void) {
    const file=indexFile(path), staging=file+'.building';
    const until=taipeiSql(anchor), from=taipeiSql(new Date(+anchor-15*86400000));
    rmSync(staging,{force:true});
    const out=new DatabaseSync(staging);
    let closed=false;
    try {
        out.exec(`PRAGMA journal_mode=OFF; PRAGMA cache_size=-16384; PRAGMA max_page_count=524288;
            CREATE TABLE metadata(version TEXT, "from" TEXT, until TEXT, matchedAt TEXT, videos INTEGER, rule TEXT);
            CREATE TABLE videos(pk INTEGER PRIMARY KEY, id TEXT, channel INTEGER, digest TEXT, profile TEXT, hits TEXT);
            CREATE TABLE terms(term TEXT,pk INTEGER,PRIMARY KEY(term,pk)) WITHOUT ROWID;`);
        const insert=out.prepare('INSERT INTO videos VALUES(?,?,?,?,?,?)');
        const link=out.prepare('INSERT INTO terms VALUES(?,?)');
        const profiles=new Map<number,DescriptionTemplateProfile>();
        let before=until, pk=0, videos=0;
        for (;;) {
            signal.throwIfAborted();
            const [rows]=await db.query<RowDataPacket[]>(`SELECT v.pk,v.u_id,v.videoId,v.publishedAt,
                LEFT(v.title,1001) title, LEFT(v.description,20001) description
                FROM urt_video v WHERE v.publishedAt>=? AND (v.publishedAt<? OR (v.publishedAt=? AND v.pk<?))
                AND NOT EXISTS (SELECT 1 FROM urt_video newer WHERE newer.videoId=v.videoId AND BINARY newer.videoId=BINARY v.videoId AND newer.pk>v.pk)
                ORDER BY v.publishedAt DESC,v.pk DESC LIMIT 250`,[from,before,before,pk]);
            if (!rows.length) break;
            if (videos+rows.length>200000) throw Error('Video index exceeds row budget');
            const missing=rows.map(r=>Number(r.u_id)).filter(id=>!profiles.has(id));
            for(const [id,result] of await loadDescriptionTemplateProfiles(db,missing,until)) {
                if(!result.profile || profiles.size>=6000) throw Error('Video profile unavailable');
                profiles.set(id,result.profile);
            }
            out.exec('BEGIN');
            for (const row of rows) {
                const video={pk:Number(row.pk),channelId:Number(row.u_id),videoId:row.videoId,title:row.title??'',description:row.description??''};
                if(!Number.isSafeInteger(video.pk)||video.pk<1||!/^[a-zA-Z0-9_-]{11}$/.test(video.videoId)
                    ||video.title.length>1000||video.description.length>20000) throw Error('Invalid video source');
                const profile=profiles.get(video.channelId)!;
                const hits=matchVideo(video,snapshot,profile);
                insert.run(video.pk,video.videoId,video.channelId,sourceTextFingerprint(video.title,video.description),profile.digest,JSON.stringify(hits));
                for(const term of new Set(hits.map(hit=>asciiCaseFold(hit[3])))) link.run(term,video.pk);
                videos++;
            }
            out.exec('COMMIT');
            const last=rows.at(-1)!;
            before=last.publishedAt;
            pk=Number(last.pk);
            if(videos%10000===0) progress?.(videos);
            if(rows.length<250) break;
            await delay(25,undefined,{signal});
        }
        signal.throwIfAborted();
        if(!videos) throw Error('Empty video source');
        const meta:IndexMeta={version:snapshot.id,from,until,matchedAt:new Date().toISOString(),videos,rule:MATCH_RULE};
        out.prepare('INSERT INTO metadata VALUES(?,?,?,?,?,?)').run(meta.version,from,until,meta.matchedAt,videos,MATCH_RULE);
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
