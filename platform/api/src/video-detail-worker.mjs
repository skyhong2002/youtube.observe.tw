// Workers do not inherit the entry point's TypeScript loader on every supported Node release.
import {workerData} from 'node:worker_threads';
import {register} from 'tsx/esm/api';
register();
if(workerData==='PEOPLE')await import('./people-worker.ts');
else await import('./video-detail-worker.ts');
