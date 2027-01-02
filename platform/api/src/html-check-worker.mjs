import {register} from 'tsx/esm/api';
import {parentPort,workerData} from 'node:worker_threads';
register();
const {securePublicHtml}=await import('./public-html-csp.ts');
parentPort.on('message',({id,html})=>{
  try{
    const result=securePublicHtml(Buffer.from(html.buffer,html.byteOffset,html.byteLength),workerData);
    const body=Uint8Array.from(result.body);
    parentPort.postMessage({id,result:{...result,body}},[body.buffer]);
  }catch{parentPort.postMessage({id});}
});
parentPort.postMessage({ready:true});
