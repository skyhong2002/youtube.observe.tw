/** Coalesce concurrent probes and briefly cache both success and failure. */
export function readinessProbe(check: () => Promise<boolean>, now = () => Date.now(), ttlMs = 3000) {
  let cached = false, expires = 0, pending: Promise<boolean> | undefined;
  return async (): Promise<boolean> => {
    if (now() < expires) return cached;
    if (!pending) pending = check().catch(() => false).then(value => { cached = value; expires = now() + ttlMs; return value; }).finally(() => { pending = undefined; });
    return pending;
  };
}

export type RuntimeChecks = { api: string; ui: string; security: string };
/**
 * Container liveness for the web role. Replacing the only web task cannot repair a
 * saturated reader pool or a slow database; it turns degraded data into a public 502.
 * Once the API has been ready since this boot, its database check no longer decides
 * liveness. Before the first ready API check (cold start, bad release, wrong
 * credentials) liveness still requires it, so a broken release keeps failing its
 * start-up check. UI and security headers are local and always required.
 */
export function runtimeLiveness(checks: RuntimeChecks, apiSeenReady: boolean) {
  const api = checks.api === 'ready' ? 'ready' : apiSeenReady ? 'degraded' : 'unavailable';
  return { live: checks.ui === 'ready' && checks.security === 'ready' && api !== 'unavailable', checks: { ...checks, api } };
}

/**
 * Reject when `work` has not settled within `ms`. /runtime/live judges the last
 * completed check, so every part of that check must finish: a Next child that accepts
 * connections but never answers would otherwise hold the check open for undici's 300 s
 * header timeout while liveness kept reporting the last good result.
 */
export function withDeadline<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('deadline exceeded')), ms); });
  return Promise.race([work, deadline]).finally(() => clearTimeout(timer));
}

/** Probe both paths. A cached ISR document can outlive a failing report reader,
 * and a working API cannot prove that Next delivered a usable HTML document. */
export function homeChecks(page:{statusCode:number;body:string},report:{statusCode:number;body:string},requireRanking:boolean){
  const markup=page.body;
  const documentOK=page.statusCode===200&&!markup.includes('資料暫時無法讀取')&&
    markup.includes('id="home-keyword-ranking"')&&(!requireRanking||/<a\b[^>]*rankingPool=early/.test(markup));
  let dataOK=false;
  try{
    const {data}=JSON.parse(report.body);
    const {keywords,keywordToday}=data.exploration;
    dataOK=report.statusCode===200&&Number.isSafeInteger(data.summary.videos)&&(!requireRanking||
      (data.summary.videos>0&&!!keywords.version&&keywords.version===keywordToday.version&&
      [keywords,keywordToday].every(w=>w.status==='synchronized'&&Array.isArray(w.rows)&&w.rows.length>0&&
        w.rows.every((r:{term:string;videoCount:number})=>typeof r.term==='string'&&r.term.length&&Number.isInteger(r.videoCount)&&r.videoCount>0))));
  }catch{/* Only fixed state names leave this check. */}
  return {homepage:documentOK?'ready':'unavailable',homeData:dataOK?'ready':'unavailable'};
}
