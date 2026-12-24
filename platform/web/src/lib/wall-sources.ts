import type {VideoData} from "./api";
import {RECOVERY_BUDGET_MS,type ReadApi} from "../components/people/observation-recovery";

/** A wall has four windows; more slots than this are left for the reader's own check. */
export const WALL_LOOKUP_LIMIT=4;
export interface WallRecord {id:string;title:string;channelId:number;channelTitle:string;liveAt:string|null;updatedAt:string|null}
export type WallLookup=WallRecord|"missing"|"unchecked";

/** The stored record of exactly this video, or null when the response is about something else. */
export function wallRecord(data:VideoData,id:string):WallRecord|null{
    const video=data?.video;
    if(video?.id!==id||typeof video.title!=="string"||typeof video.channelTitle!=="string")return null;
    return {id,title:video.title,channelId:video.channelId,channelTitle:video.channelTitle,
        liveAt:data.liveHistory?.at(-1)?.time??null,updatedAt:video.updatedAt??null};
}
/** One read per video of this site's own API, started together under one deadline. A failed or late read is
 * "unchecked", never "missing"; only the API's 404 establishes that. */
export function wallLookups(read:ReadApi,ids:string[],budget=RECOVERY_BUDGET_MS):Map<string,Promise<WallLookup>>{
    const lookup=async(id:string):Promise<WallLookup>=>{
        let timer:ReturnType<typeof setTimeout>|undefined;
        try{
            const result=await Promise.race([
                read<VideoData>(`videos/${encodeURIComponent(id)}`,{},{optional:true}),
                new Promise<null>(resolve=>{timer=setTimeout(resolve,budget,null);}),
            ]);
            if(!result)return "unchecked";
            if(!result.ok)return result.status===404?"missing":"unchecked";
            return wallRecord(result.response.data,id)??"unchecked";
        }catch{return "unchecked";}
        finally{clearTimeout(timer);}
    };
    return new Map([...new Set(ids)].slice(0,WALL_LOOKUP_LIMIT).map(id=>[id,lookup(id)]));
}
