// Workers do not inherit the entry point's TypeScript loader on every supported Node release.
import {register} from 'tsx/esm/api';
register();
await import('./video-detail-worker.ts');
