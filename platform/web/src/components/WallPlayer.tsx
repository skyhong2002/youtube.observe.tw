'use client';

import type {VideoData} from '@/lib/api';
import {readPublicResponse} from '@/lib/public-data';
import { useRef, useState } from 'react';

type Stream = {id:string; label:string};
export function WallGrid({streams}:{streams:(Stream & {slot:number})[]}) {
    const [loaded,setLoaded]=useState<number[]>([]);
    const all=loaded.length===streams.length;
    return <>
        <button type="button" className="mb-3 min-h-11 rounded-full border border-zinc-300 px-4 text-sm dark:border-zinc-700"
            onClick={()=>setLoaded(all?[]:streams.map(s=>s.slot))}>
            {all?'關閉全部播放器':'載入全部播放器'}（{streams.length}）
        </button>
        <div className="grid gap-4 md:grid-cols-2">
            {streams.map(s=><WallPlayer key={s.slot} label={s.label} id={s.id} opened={loaded.includes(s.slot)}
                onChange={open=>setLoaded(current=>open?[...current,s.slot]:current.filter(slot=>slot!==s.slot))}/>)}
        </div>
    </>;
}

/** A third-party frame exists only while this slot is enabled. */
export default function WallPlayer({id,label,opened,onChange}:Stream & {opened:boolean;onChange:(open:boolean)=>void}) {
    const toggle=useRef<HTMLButtonElement>(null);
    const change=(open:boolean)=>{
        onChange(open);
        requestAnimationFrame(()=>toggle.current?.focus({preventScroll:true}));
    };
    return <section className="min-w-0 overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800">
        <div className="flex flex-wrap items-center justify-between gap-x-3 px-4">
            <h2 className="text-base font-semibold [overflow-wrap:anywhere]">{label}{/^直播 \d+$/.test(label)&&<span className="ml-2 text-sm font-normal text-zinc-600 dark:text-zinc-400">{id}</span>}</h2>
            {opened&&<button ref={toggle} type="button" className="min-h-11 text-sm underline" onClick={()=>change(false)}>關閉播放器<span className="sr-only"> {label}</span></button>}
            <a href={`https://www.youtube.com/watch?v=${id}`} target="_blank" rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center text-sm text-brand-700 hover:underline dark:text-brand-300">
                在 YouTube 開啟<span className="sr-only"> {label}（另開分頁）</span> ↗
            </a>
        </div>
        {/^直播 \d+$/.test(label) && <WallSource key={id} id={id} label={label}/>}
        {opened ? <><iframe title={label} src={`https://www.youtube-nocookie.com/embed/${id}?autoplay=0`}
            allow="encrypted-media; picture-in-picture; fullscreen" allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin" className="block aspect-video w-full border-0 bg-zinc-950" />
            <p className="px-4 py-2 text-sm text-zinc-600 dark:text-zinc-300">若畫面空白或限制嵌入，請
                <a className="ml-1 text-brand-700 underline dark:text-brand-300" href={`https://www.youtube.com/watch?v=${id}`} target="_blank" rel="noopener noreferrer">直接觀看 {label} ↗</a>
            </p></>
        : <button type="button" ref={toggle} onClick={() => change(true)}
            className="flex aspect-video w-full flex-col items-center justify-center gap-3 bg-zinc-900 text-sm text-white hover:bg-zinc-800 focus-visible:-outline-offset-4 dark:bg-zinc-800 dark:hover:bg-zinc-700">
            <svg width="52" height="36" viewBox="0 0 52 36" aria-hidden="true"><rect width="52" height="36" rx="9" fill="#f00"/><path d="M21 10L35 18L21 26Z" fill="white"/></svg>
            載入播放器<span className="sr-only"> {label}</span>
        </button>}
    </section>;
}

/** Only anonymous wall slots need an optional lookup. No third-party
 * connection or automatic playback is triggered by checking a source. */
function WallSource({id,label}:Stream) {
    const [state,setState]=useState<'idle'|'loading'|'missing'|'failed'|{channel:string;title:string}>('idle');
    async function lookup(){
        setState('loading');
        try{
            const response=await fetch('/api/v1/videos/'+encodeURIComponent(id),{
                credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(5000),
                headers:{Accept:'application/json'},
            });
            const result=await readPublicResponse<VideoData>(response);
            if(!result.ok){setState(result.status===404?'missing':'failed');return;}
            const video=result.response.data.video;
            if(video?.id!==id || typeof video.title!=='string' || typeof video.channelTitle!=='string'){
                setState('failed');
                return;
            }
            setState(video.channelTitle||video.title?{channel:video.channelTitle,title:video.title}:'missing');
        }catch{setState('failed');}
    }
    return <div className="flex flex-wrap items-center gap-x-3 px-4 text-sm text-zinc-600 dark:text-zinc-300">
        {typeof state==='string' && state!=='missing' && <button type="button" disabled={state==='loading'}
            className="min-h-11 text-brand-700 hover:underline dark:text-brand-300" onClick={lookup}>
            {state==='failed'?'重試':'核對本站來源'}<span className="sr-only"> {label}</span>
        </button>}
        <div role="status" className="wrap-anywhere empty:hidden">
            {state==='loading'?'查詢中…':state==='missing'?'本站未收錄這個來源，無法核對頻道。':state==='failed'?'暫時無法取得來源。':
                typeof state==='object'?<p className="mb-2"><strong>{state.channel||'頻道名稱未記錄'}</strong> · {state.title||'影片標題未記錄'}</p>:null}
        </div>
    </div>;
}
