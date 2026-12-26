import type {VideoData} from "./api";
import type {LiveWallRecord} from "../../../api/src/contracts";

export type WallRecord=LiveWallRecord&{id:string};
/** The stored record of exactly this video, or null when the response is about something else. */
export function wallRecord(data:VideoData,id:string):WallRecord|null{
    const video=data?.video;
    if(video?.id!==id||typeof video.title!=="string"||typeof video.channelTitle!=="string")return null;
    return {id,title:video.title,channelId:video.channelId,channelTitle:video.channelTitle,
        liveAt:data.liveHistory?.at(-1)?.time??null,updatedAt:video.updatedAt??null};
}
