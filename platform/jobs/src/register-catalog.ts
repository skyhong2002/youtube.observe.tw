import {readFileSync,statSync} from 'node:fs';
import {createHash} from 'node:crypto';
import type {RowDataPacket} from 'mysql2/promise';
import {connectDatabase,withWriterLock} from './database.js';
import {assertExecute,executionPolicy} from './policy.js';
import {SOURCE,VOCABULARY_JOB} from './vocabulary.js';
import {MATCH_RULE} from '../../shared/youtube-match-policy.js';
import {assertVocabularyBudget} from './vocabulary-budget.js';

export function catalogRecord(value:unknown){
    const r=value as {id:string;active:string;checksum:string;base:string;terms:string[];publishedAt:string};
    if(!r||!/^trends-[a-f0-9]{64}$/.test(r.id)||!/^[-a-zA-Z0-9_]{1,100}$/.test(r.base)||
        !/^[-a-zA-Z0-9_]{1,100}$/.test(r.active)||!/^([a-f0-9]{64})$/.test(r.checksum)||
        !Array.isArray(r.terms)||!r.terms.length||r.terms.length>250000||
        new Date(r.publishedAt).toISOString()!==r.publishedAt)throw Error('Invalid catalog manifest');
    assertVocabularyBudget(r.terms.map(term=>({term})));
    const hash=createHash('sha256').update(JSON.stringify([MATCH_RULE,r.base,r.active,r.checksum]));
    const unique=new Set(r.terms);
    for(const label of [...unique].sort())hash.update(JSON.stringify(label)+'\n');
    if(unique.size!==r.terms.length||r.id!=='trends-'+hash.digest('hex'))throw Error('Catalog identity mismatch');
    return {id:r.id,source:SOURCE,matchingRule:MATCH_RULE,coverage:'trend-vocabulary',active:r.active,
        checksum:r.checksum,base:r.base,count:r.terms.length,publishedAt:r.publishedAt};
}

// Register only the small foreign-key parent. The quality workflow's current
// pointer and all legacy evidence are deliberately untouched.
export async function registerCatalog(file:string,execute=false,env=process.env){
    if(statSync(file).size>12*1024*1024)throw Error('Catalog manifest too large');
    const record=catalogRecord(JSON.parse(readFileSync(file,'utf8')));
    if(execute)assertExecute(VOCABULARY_JOB,executionPolicy(env,'execute'));
    const db=await connectDatabase(env);
    try{
        return await withWriterLock(db,VOCABULARY_JOB,async owned=>{
            const load=async()=> (await db.execute<RowDataPacket[]>('SELECT status,snapshot FROM ts_vocabulary_runs WHERE id=?',[record.id]))[0][0];
            const existing=await load();
            if(execute&&!existing){
                const [parent]=await db.execute<RowDataPacket[]>('SELECT run_id FROM ts_vocabulary_current WHERE source=?',[SOURCE]);
                if(parent[0]?.run_id!==record.base)throw Error('Stale base');
                await owned();
                await db.execute("INSERT INTO ts_vocabulary_runs (id,window_since,window_until,status,snapshot,published_at) VALUES (?,?,?,'catalog',?,CURRENT_TIMESTAMP(3))",
                    [record.id,record.publishedAt,record.publishedAt,JSON.stringify(record)]);
            }
            const row=existing??(execute?await load():null);
            if(row){
                const data=JSON.parse(row.snapshot);
                if(row.status!=='catalog'||data.id!==record.id||data.source!==SOURCE||data.count!==record.count||data.matchingRule!==MATCH_RULE)
                    throw Error('Registration conflict');
            }
            return {mode:execute?'execute':'preview',id:record.id,terms:record.count,registered:!!row,pointerChanged:false};
        });
    }finally{db.destroy();}
}
