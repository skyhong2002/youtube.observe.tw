import {rebaseTagDraft} from '@/lib/channel-admin-client';
/** `base` is what the channel carried when the edit was made; the difference to `wanted` is the edit. */
export interface TagDraft {base:number[];wanted:Set<number>}
/** Unsaved category edits by channel, kept outside the editors so opening another channel loses none of them. */
export function createTagDrafts(){
 const drafts=new Map<number,TagDraft>();
 return {
  /** The kept edit carried over to the channel's current categories, or a fresh one. */
  open(channelId:number,current:number[]):TagDraft{const kept=drafts.get(channelId);return {base:current,wanted:new Set(kept?rebaseTagDraft(kept.base,[...kept.wanted],current):current)};},
  keep(channelId:number,draft:TagDraft){drafts.set(channelId,draft);},
  /** Forget an edit once it was sent or cancelled. With `sent`, only if it was not changed meanwhile. */
  drop(channelId:number,sent?:TagDraft){if(!sent||drafts.get(channelId)===sent)drafts.delete(channelId);},
 };
}
export type TagDrafts=ReturnType<typeof createTagDrafts>;
interface Save {
 send:()=>Promise<unknown>;
 /** Whether the editor that started the save is still the one on screen. */
 isOpen:()=>boolean;
 onQueued:()=>void;onSent:()=>void;onError:(error:unknown)=>void;onDetachedError:(error:unknown)=>void;
}
/** Send one editor's change. The answer may arrive after the administrator moved on to another channel: then it
 * must not touch the editor now open, and a failure is reported outside of it. */
export async function saveTags({send,isOpen,onQueued,onSent,onError,onDetachedError}:Save){
 try{await send();}catch(error){if(isOpen())onError(error);else onDetachedError(error);return;}
 onQueued();if(isOpen())onSent();
}
