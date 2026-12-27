'use client';
import {useState} from 'react';
import {button,field,muted} from '@/components/reader/styles';
import type {ParsedOptions} from './messages';

const limit={key:'limit',label:'處理筆數上限',max:50};
const fields={
  'youtube.videos.stats':[limit,{key:'videoId',label:'指定影片 ID',max:0}],
  'youtube.channels.stats':[limit,{key:'u_id',label:'指定頻道編號',max:2147483647},{key:'hours',label:'更新間隔（小時）',max:168}],
} as const;
/** What an execute run changes, for the jobs with fields. Other jobs keep their code alone. */
export const jobInfo:Record<string,{name:string;effect:string}>={
  'youtube.videos.stats':{name:'影片統計',effect:'執行後會向 YouTube 讀取影片的觀看、喜歡與留言數並更新本站紀錄，會使用 API 額度。'},
  'youtube.channels.stats':{name:'頻道統計',effect:'執行後會向 YouTube 讀取頻道的訂閱、觀看與影片數並更新本站紀錄，會使用 API 額度。'},
};

export function WorkflowOptions({job,options,parsed,disabled,description,onChange}:{
 job:string;options:string;parsed:ParsedOptions;disabled:boolean;description:string;onChange:(text:string)=>void;
}){
 const [advanced,setAdvanced]=useState(false);
 const inputs=Object.hasOwn(fields,job)?fields[job as keyof typeof fields]:null;
 const editable=inputs&&parsed.ok&&Object.entries(parsed.value).every(([key,value])=>
    inputs.some(input=>input.key===key)&&(typeof value==='string'||typeof value==='number'));
 const raw=advanced||!editable;
 return <>
  {inputs&&<div className="flex flex-wrap items-center justify-between gap-2">
   <h3 className="font-medium">{jobInfo[job]?.name}參數</h3>
   <button type="button" className={button} disabled={disabled||!editable} onClick={()=>setAdvanced(!raw)}>
    {raw?'切換為欄位':'進階 JSON'}
   </button>
  </div>}
  {jobInfo[job]&&<p className={'mb-0 '+muted}>{jobInfo[job].effect}</p>}
  {raw?<div>
   <label className="grid gap-1 font-medium">工作參數（JSON）<textarea className={`${field} w-full font-mono font-normal disabled:cursor-not-allowed disabled:bg-zinc-100 dark:disabled:bg-zinc-800`} disabled={disabled} rows={job?7:2} value={options} onChange={e=>onChange(e.target.value)} spellCheck={false} aria-invalid={!parsed.ok||undefined} aria-describedby={description}/></label>
   {inputs&&parsed.ok&&!editable&&<p className={muted}>這組參數含進階欄位，請留在 JSON 模式編輯。</p>}
  </div>:inputs&&parsed.ok&&<fieldset className="grid min-w-0 gap-3 sm:grid-cols-3" disabled={disabled}>
   <legend className={'mb-2 '+muted}>選填。空白欄位不會送出，請先檢查參數。</legend>
   {inputs.map(({key,label,max})=><label key={key} className="grid min-w-0 gap-2 text-sm font-medium">
    {label}
    <input className={field+' min-w-0 w-full font-normal'} value={String(parsed.value[key]??'')}
     inputMode={max?'numeric':'text'} autoComplete="off" spellCheck={false}
     placeholder={max?'1–'+max:'影片識別碼'} onChange={e=>{
       const text=e.target.value, next={...parsed.value};
       if(!text)delete next[key];
       else next[key]=max&&/^[1-9]\d*$/.test(text)&&Number(text)<=max?Number(text):text;
       onChange(JSON.stringify(next));
     }}/>
   </label>)}
  </fieldset>}
 </>;
}
