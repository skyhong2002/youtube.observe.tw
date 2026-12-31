'use client';
import {useState} from 'react';
import type {Search} from '@/lib/api';
import {reportStyle as ui} from '@/lib/report-styles';
import {shiftTrendDate,trendPeriods,trendWindows,type TrendSettings} from '../../../shared/trend-settings';

type Props={path:string;search:Search;from:string;to:string;settings:TrendSettings};
const timeKeys=['days','from','to','today','date'];
const valid=(d:string)=>/^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d));
export function TrendControls({path,search,from,to,settings}:Props){
    const [start,setStart]=useState(from),[end,setEnd]=useState(to);
    const [size,setSize]=useState(settings.window);
    const [aggregation,setAggregation]=useState(settings.aggregation);
    const channel=path.startsWith('/channels/');
    const city=path==='/mayor'||path.startsWith('/mayor/cities/');
    const [period,setPeriod]=useState(channel&&search.all==='1'?'all':
        String(trendPeriods.find(days=>valid(to)&&shiftTrendDate(to,1-days)===from)??'custom'));
    const custom=period==='custom',all=period==='all';
    const group=/^\/groups\/[^/]+\/trends$/.test(path);
    const daily=path==='/live/trends/daily';
    const omitted=['offset','analysis','window','aggregation',...timeKeys,...(channel?['all']:[]),...(city?['view']:[])];
    const max=path.endsWith('/live')?120:
        path.startsWith('/keywords/')||path==='/tags/compare'||path.endsWith('/hours')||path.endsWith('/trend')?90:366;
    const boundedLive=daily||path==='/live/hours';
    const options=trendPeriods.filter(n=>valid(end)&&(!boundedLive||shiftTrendDate(end,1-n)>='2022-11-19'));
    const lower=valid(end)?shiftTrendDate(end,1-max):undefined;
    const minimum=boundedLive&&(!lower||lower<'2022-11-19')?'2022-11-19':lower;
    return <form method="get" action={path} aria-label="趨勢設定"
        onSubmit={event=>{
            // The city chart switches raw/share in history without a server render.
            if(!city)return;
            const view=event.currentTarget.querySelector<HTMLInputElement>('input[name=view]');
            if(view)view.disabled=new URLSearchParams(location.search).get('view')!=='share';
        }} className="my-3 flex flex-wrap items-end gap-2 text-sm">
        {Object.entries(search).filter(([key])=>!omitted.includes(key)).flatMap(([key,value])=>
            [value].flat().map((v,i)=>v!==undefined&&<input type="hidden" key={key+i} name={key} value={v}/>))}
        {city&&<input type="hidden" name="view" value="share" disabled={search.view!=='share'}/>}
        {all?<input type="hidden" name="all" value="1"/>:<>
            {group&&<input type="hidden" name="from" value={valid(start)&&start!==end?shiftTrendDate(start,-1):start}/>}
            {daily&&<input type="hidden" name="today" value="1"/>}
        </>}
        <label className={ui.label}>查詢期間
            <select className={ui.input} value={period} onChange={e=>{
                const value=e.target.value;
                setPeriod(value);
                if(valid(end)&&Number(value))setStart(shiftTrendDate(end,1-Number(value)));
            }}>
                {options.map(n=><option key={n} value={n}>{n} 天</option>)}
                <option value="custom">自訂日期</option>
                {channel&&<option value="all">全部歷史</option>}
            </select>
        </label>
        {!all&&<div className={custom?'flex flex-wrap gap-2':'hidden'}>
            <label className={ui.label}>起日（含）
                <input className={ui.input} name={group?undefined:'from'} type="date" value={start} required
                    min={custom?minimum:undefined} max={end} onChange={e=>setStart(e.target.value)}/>
            </label>
            <label className={ui.label}>迄日（含）
                <input className={ui.input} name="to" type="date" value={end} required onChange={e=>setEnd(e.target.value)}/>
            </label>
        </div>}
        {all&&end&&<input type="hidden" name="to" value={end}/>}
        <label className={ui.label}>移動窗口
            <select className={ui.input} name="window" value={size} onChange={e=>setSize(Number(e.target.value))}>
                {trendWindows.map(n=><option key={n} value={n}>{n===1?'1 天（原始值）':n+' 天'}</option>)}
            </select>
        </label>
        <label className={ui.label}>計算方式
            <select className={ui.input} name="aggregation" disabled={size===1} value={size===1?'raw':aggregation}
                onChange={e=>setAggregation(e.target.value==='avg'?'avg':'sum')}>
                {size===1?<option value="raw">當日原值</option>:<>
                    <option value="sum">移動加總</option><option value="avg">移動平均</option>
                </>}
            </select>
        </label>
        <button className={ui.primary}>套用趨勢</button>
        {custom&&<span className="py-3 text-xs text-zinc-600 dark:text-zinc-400">最多 {max} 天</span>}
        {!custom&&!all&&<span className="self-end py-3 text-xs tabular-nums text-zinc-600 dark:text-zinc-400">{start} 至 {end}</span>}
    </form>;
}
