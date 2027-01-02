import {parentPort,workerData} from 'node:worker_threads';
import mysql from 'mysql2/promise';
import {archiveIndex,type SearchInput} from './search-index.js';
import {appendChanges} from '../../runtime/search-build.js';

const port=parentPort!,dir=String(workerData);
const index=archiveIndex(dir);
port.on('message',({seq,input}:{seq:number;input:SearchInput})=>{
    try{
        const result=index.lookup(input);
        port.postMessage({seq,result},[result.keys.buffer as ArrayBuffer]);
    }catch{console.error('SEARCH_LOOKUP_FAILED');port.postMessage({seq});}
});
port.postMessage({ready:true});
void index.warm().then(()=>console.log('SEARCH_WARM'),()=>console.error('SEARCH_WARM_FAILED'));
async function refresh(){
    let db:mysql.Connection|undefined;
    try{
        db=await mysql.createConnection({uri:process.env.DATABASE_URL!,dateStrings:true,connectTimeout:5000});
        await db.query('SET SESSION max_statement_time=5');
        await appendChanges(db,dir);
    }catch{console.error('SEARCH_REFRESH_FAILED');}
    finally{db?.destroy();setTimeout(refresh,30*60000).unref();}
}
setTimeout(refresh,15000).unref();
