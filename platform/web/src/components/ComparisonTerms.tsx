'use client';

import {useEffect,useRef,useState} from 'react';
import {reportStyle as ui} from '@/lib/report-styles';

export function ComparisonTerms({initial,defaults}:{initial:string;defaults:string}) {
    const [value,setValue]=useState(initial);
    const input=useRef<HTMLInputElement>(null);
    const terms=[...new Set(value.split(',').map(term=>term.trim()).filter(Boolean))];
    const error=value!==''&&!terms.length?'請輸入要比較的詞彙。':terms.length>12?'一次最多比較 12 個詞彙。':terms.some(term=>term.length>240)?'每個詞彙最多 240 個字元。':'';
    useEffect(()=>{input.current?.setCustomValidity(error);},[error]);
    return <div className="grid min-w-0 basis-full gap-2">
        <label className={ui.label}>比較詞彙（以半形逗號分隔，最多 12 個）
            <input ref={input} className={ui.input+' w-full sm:max-w-2xl'} name="tags" maxLength={2048}
                value={value} aria-invalid={!!error} onChange={event=>setValue(event.target.value)}/>
        </label>
        <div className="flex flex-wrap items-center gap-1.5">
            <span role="status" className="mr-1 text-xs text-zinc-600 dark:text-zinc-300">{value===''?'留空將比較預設詞彙「'+defaults.replaceAll(',','、')+'」，沿用其他條件。':`已選 ${terms.length} 個`}</span>
            {terms.map(term=><button key={term} type="button" aria-label={'移除 '+term}
                className="inline-flex min-h-10 max-w-full items-center gap-2 rounded-full bg-zinc-100 px-3 hover:bg-brand-50 dark:bg-zinc-800 dark:hover:bg-brand-950"
                onClick={()=>{
                    setValue(terms.filter(other=>other!==term).join(','));
                    input.current?.focus();
                }}>
                <span className="[overflow-wrap:anywhere]">{term}</span><span aria-hidden="true">×</span>
            </button>)}
        </div>
        {error && <p role="alert" className="text-brand-700 dark:text-brand-300">{error}</p>}
    </div>;
}
