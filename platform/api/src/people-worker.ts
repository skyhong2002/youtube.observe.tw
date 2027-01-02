import {parentPort} from 'node:worker_threads';
import {createReader,DataSourceUnavailable} from './db/client.js';
import {loadPeople,type PeopleRequest} from './reports/people-request.js';
import {enablePeopleCache} from './reports/people-sources.js';
import {BadQuery,NotFound} from './reports/query.js';

if(!parentPort)throw Error('Dedicated report worker required');
const port=parentPort;
const reader=createReader(process.env.DATABASE_URL,{acquireMs:5200,statementMs:5000},{connectionLimit:1,queueLimit:16});
enablePeopleCache(reader,true);
port.on('message',async({input,seq}:{input:PeopleRequest;seq:number})=>{
    try{
        const data=await loadPeople(reader,input);
        port.postMessage({seq,data});
    }catch(e){
        // Only validation errors carry a client-facing message.
        if(e instanceof BadQuery)return port.postMessage({seq,status:400,message:e.message});
        if(e instanceof DataSourceUnavailable)return port.postMessage({seq,status:503,category:e.category});
        const status=e instanceof NotFound?404:(e as {statusCode?:number})?.statusCode===422?422:500;
        port.postMessage({seq,status});
    }
});
port.postMessage({ready:true});
