"use client";

import {useEffect, useRef, useState} from "react";
import {firstGrapheme} from "@/lib/media-presentation";

export function PersonAvatar({name, src, size = 32}: {name: string; src?: string; size?: number}) {
    const [failed, setFailed] = useState<string>();
    const image = useRef<HTMLImageElement>(null);
    useEffect(() => {
        if (image.current?.complete && !image.current.naturalWidth) setFailed(src);
    }, [src]);
    return <span aria-hidden="true" className="inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-zinc-100 font-medium text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"
        style={{width:size, height:size, fontSize:size*0.45}}>
        {src && src !== failed ? <img key={src} ref={image} src={src} width={size} height={size} alt=""
            loading={size > 32 ? "eager" : "lazy"} referrerPolicy="no-referrer" className="size-full object-cover"
            onError={() => setFailed(src)}/> : firstGrapheme(name)}
    </span>;
}
