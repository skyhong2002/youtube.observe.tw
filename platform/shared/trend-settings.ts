export const trendWindows = [1, 3, 7, 14, 30] as const;
export const trendPeriods = [7, 14, 30, 90] as const;
export type TrendSettings = { window: number; aggregation: 'sum' | 'avg' };
export const windowTitle = ({window,aggregation}:TrendSettings) =>
    window === 1 ? '單日原值' : (window===7?'七日':window+' 日')+(aggregation==='avg'?'移動平均':'移動加總');
export const shiftTrendDate = (day:string, offset:number) =>
    new Date(Date.parse(day)+offset*86400000).toISOString().slice(0,10);

export function trendRoute(path:string) {
    return /^\/(?:keywords\/[^/]+\/(?:groups|live)\/trends|groups\/[^/]+\/(?:trends|live)|tags\/(?:compare|(?:\d+\/)?trends)|channels\/\d+\/trends|live\/(?:trends\/daily|(?:groups\/[^/]+\/)?hours|videos\/[^/]+\/trend)|mayor(?:\/cities\/[^/]+)?)$/.test(path);
}
