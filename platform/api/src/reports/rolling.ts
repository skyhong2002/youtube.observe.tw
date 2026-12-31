import {trendWindows, windowTitle, shiftTrendDate, type TrendSettings} from '../../../shared/trend-settings.js';
import {BadQuery,type Query} from './query.js';
import {ReportReadBound} from './cache-weights.js';

export function rolling(q:Query, defaultWindow=7, defaultAggregation:TrendSettings['aggregation']='sum'){
    const size=q.window===undefined?defaultWindow:trendWindows.find(n=>String(n)===q.window);
    const aggregation=q.aggregation===undefined?defaultAggregation:q.aggregation;
    if(!size || (aggregation!=='avg' && aggregation!=='sum'))throw new BadQuery('Invalid trend window or aggregation.');
    const settings:TrendSettings={window:size,aggregation};
    const label=windowTitle(settings);
    const explicit=q.window!==undefined || q.aggregation!==undefined;
    const start=(day:string)=>shiftTrendDate(day,1-size);
    const intervals=new Map<string,string[]>();
    const dates=(day:string)=>{
        let days=intervals.get(day);
        if(!days){
            days=Array.from({length:size},(_,i)=>shiftTrendDate(day,-i));
            intervals.set(day,days);
        }
        return days;
    };
    function value(sum:number|null,known:number){
        if(!known || sum===null)return null;
        if(!Number.isFinite(sum)||Math.abs(sum)>Number.MAX_SAFE_INTEGER)throw new ReportReadBound('Trend value exceeds numeric precision.');
        return aggregation==='avg'?sum/known:sum;
    }
    function collect(day:string,read:(date:string)=>number|null|undefined){
        let sum=0,known=0;
        for(const date of dates(day)){
            const n=read(date);
            if(n==null)continue;
            sum+=n;
            known++;
        }
        return value(sum,known);
    }
    const note=size===1?'每點僅使用當日原值，缺值留白。':
        `每點回看含當日的 ${size} 天，${aggregation==='avg'?'加總後除以有值日數':'加總有值日'}。缺日和未知欄位不補零，整個窗口無值時留白。`;
    const params:Record<string,string>=explicit?{window:String(size),aggregation}:{};
    return {size,aggregation,settings,label,explicit,start,dates,value,collect,note,params};
}
