'use client';
import {useState} from 'react';
import type {periodModel,PeriodChoice} from '@/lib/live-period-fields';
import {reportStyle as ui} from '@/lib/report-styles';

const names={day:'單日',range:'日期區間',recent:'回看日數',year:'年初至結束日'};
export function LivePeriodFields({model:m,compact=false}:{compact?:boolean;model:NonNullable<ReturnType<typeof periodModel>>}) {
    const [mode,setMode]=useState<PeriodChoice>(m.mode);
    const [end,setEnd]=useState(m.to);
    const recent=mode==='recent';
    return <fieldset className={compact?"contents":"flex min-w-0 basis-full flex-wrap items-end gap-3 border-b border-zinc-200 pb-3 dark:border-zinc-800"}>
        <legend className="sr-only">觀測期間（台北時間）</legend>
        <label className={ui.label}>{m.continuous?'歷史比較方式':'觀測期間'}
            <select className={ui.input} value={mode} onChange={e=>setMode(e.target.value as PeriodChoice)}>
                {m.choices.map(value=><option key={value} value={value}>{names[value]}</option>)}
            </select>
        </label>
        {mode==='day' && <label className={ui.label}>觀測日期<input type="date" required className={ui.input} name="date" defaultValue={m.date||m.to}/></label>}
        {mode==='year' && <input type="hidden" name="from" value="year"/>}
        <div className={mode==='range'?'grid min-w-0 grid-cols-2 gap-2 max-sm:basis-full max-[360px]:grid-cols-1 [&_input]:min-w-0 [&_input]:px-1.5':'contents'}>
        {mode==='range' && <label className={ui.label}>開始日期<input type="date" required className={ui.input} name="from" defaultValue={m.from||m.date}/></label>}
        {mode!=='day' && !(m.calendar&&recent) && <label className={ui.label}>結束日期（含當日）
            <input type="date" className={ui.input} name="to" value={end} onChange={e=>setEnd(e.target.value)}/>
        </label>}
        </div>
        {recent && <label className={ui.label}>{m.aggregate?'往前日數（另含結束日）':'回看日數（含結束日）'}
            <input className={ui.input} type="number" min={1} max={m.max} required name="days" defaultValue={m.days}/>
        </label>}
        {m.offset!==undefined && (recent||m.continuous) && !(m.continuous && end) && <label className={ui.label}>結束日提前幾天
            <input className={ui.input} type="number" min={0} max={3650} name="today" defaultValue={m.offset}/>
        </label>}
        {!(compact && mode==='year' && end && mode===m.mode && end===m.to) && <span className="basis-full text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">台北時間 · {mode==='year'
            ? (end ? end.slice(0,4)+'-01-01 至 '+end+'（含首尾）' : '從結束日當年 1 月 1 日起算')
            : '日期輸入依裝置格式 · 最多 '+(m.max+(m.aggregate?1:0))+' 日'}
            {mode!=='day' && ((!end || (m.calendar && recent))) && (m.calendar?' · 以今天結束':' · 未指定結束日以最近來源日為基準')}
        </span>}
    </fieldset>;
}
