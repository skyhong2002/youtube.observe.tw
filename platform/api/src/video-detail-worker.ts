import {parentPort} from 'node:worker_threads';
import {createReader,DataSourceUnavailable} from './db/client.js';
import {reports} from './reports/service.js';
import {enrichPublicMedia} from './reports/media.js';
import {NotFound,videoId} from './reports/query.js';

if(!parentPort)throw Error('Dedicated report worker required');
const port=parentPort;
const reader=createReader(process.env.DATABASE_URL,undefined,{connectionLimit:1,queueLimit:32});
const service=reports(reader);
port.on('message',async({input:id,seq}:{input:string;seq:number})=>{
    try{
        const data=await service.video(videoId(id));
        await enrichPublicMedia(reader,data);
        port.postMessage({seq,data});
    }catch(e){
        // Never serialize driver errors, connection configuration or SQL.
        const status=e instanceof NotFound?404:e instanceof DataSourceUnavailable?503:500;
        port.postMessage({seq,status});
    }
});
port.postMessage({ready:true});
