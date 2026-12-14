import {createHash} from 'node:crypto';
import type {ChannelEvent, Video} from './contracts.js';
import {mediaTones,mediaToneReasons as reasons,personLabel} from '../../shared/people.js';

const confidence = ['高', '中', '低'] as const;
const version = 'title-tone-v1';
export interface TitleTone {
  人物: string;
  videoId: string;
  態度: typeof mediaTones[number];
  信心: typeof confidence[number];
  判斷依據: keyof typeof reasons;
  原文: string;
  版本: typeof version;
  標題雜湊: string;
}

// Keep the sampling bound below both the provider output cap and the legacy TEXT projection.
const maxPairs = 100;
const fields = {
  人物: {type:'string',minLength:2,maxLength:80},
  videoId: {type:'string',pattern:'^[A-Za-z0-9_-]{11}$'},
  態度: {type:'string',enum:mediaTones},
  信心: {type:'string',enum:confidence},
  判斷依據: {type:'string',enum:Object.keys(reasons)},
  原文: {type:'string',minLength:3,maxLength:120},
};
export const titleToneSchema = {
  type:'array',maxItems:maxPairs,
  items:{type:'object',properties:fields,required:Object.keys(fields),additionalProperties:false},
};
export const titleToneInstruction = [
  '角度請用台灣、中國、美國、中立或無法判斷，陣營請用泛藍、泛綠、泛白、泛紅、中立或無法判斷。只根據標題有明確證據的報導視角判讀，不能從地名、人物或媒體名稱推斷。',
  '人物評價只分析媒體標題對特定人物的措辭。逐片核對每個具名人物，只列同一事件的 videoId 和人物，姓名須在該標題逐字出現。無符合資料用空陣列。',
  '原文請直接摘錄含人名、判斷依據及上下文的連續標題文字，不改字、不加省略號。禁止根據頻道、黨派、事件好壞、人物本人的立場或影片內容猜測。',
  '標題肯定為正面，標題批評為負面，事實陳述為中立，褒貶並陳為混合。轉述或引言（含他人批評或讚許）、反問、歸屬不明或證據不足一律無法判斷，信心低。',
  `每個人物和 videoId 組合只列一次。整份回應最多 ${maxPairs} 組，超過時優先涵蓋不同影片，保留事件的完整來源清單。`,
].join('');

// A title can quote criticism without the publisher endorsing it. Inspect the
// entire title even if the supplied excerpt omits the attribution or question mark.
const attribution = /[「」『』“”"]|表示|指出|直言|喊話|聲稱|抨擊|譴責|回應|控訴|爆料|轉述|引述|受訪|反問|直說|痛批|怒批|批評|稱讚|大讚|\b(?:said|says|claims|accuses|praises|slams)\b/i;
function toneFor(value: unknown, event: ChannelEvent, source: Map<string,string>): TitleTone | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string,unknown>;
  const {人物, videoId, 原文} = row;
  if (typeof 人物 !== 'string' || !personLabel(人物) || [...人物].length < 2 || [...人物].length > 80 || !event.人物.includes(人物)) return null;
  if (typeof videoId !== 'string' || !event.videoId.includes(videoId)) return null;
  const title = source.get(videoId);
  if (!title || event.人物.some(other=>other!==人物 && other.includes(人物) && title.includes(other))) return null;
  if (typeof 原文 !== 'string' || !title.includes(原文) || !原文.includes(人物) || [...原文].length > 120 ||
      !/[\p{L}\p{N}]/u.test(原文.replaceAll(人物,'')) || /[\u0000-\u001f\u007f\p{Cs}]/u.test(原文)) return null;
  if (typeof row.判斷依據 !== 'string' || !Object.hasOwn(reasons,row.判斷依據)) return null;
  const 判斷依據 = row.判斷依據 as TitleTone['判斷依據'];
  const 態度 = reasons[判斷依據];
  const 信心 = confidence.find(v=>v===row.信心);
  if (!信心 || 態度 !== row.態度) return null;
  const evidence = {人物,videoId,原文,版本:version,標題雜湊:createHash('sha256').update(title).digest('base64url')} as const;
  if (attribution.test(title)) return {...evidence,態度:'無法判斷',信心:'低',判斷依據:'轉述或引言'};
  // Ambiguous punctuation and short attribution verbs warrant abstention,
  // but do not establish that a particular speaker was quoted.
  if (信心 === '低' || 態度 === '無法判斷' || /[？?嗆諷轟]|(?<!大)批|(?<!\d)[:：](?!\d)/u.test(title)) {
    return {...evidence,態度:'無法判斷',信心:'低',判斷依據:判斷依據==='轉述或引言'?判斷依據:'證據不足'};
  }
  return {...evidence,態度,信心,判斷依據};
}

/** Optional evidence must never displace a valid channel event. A duplicate with
 * conflicting labels becomes unknown, independent of event order. */
export function attachTitleTones(events: ChannelEvent[], inputs: unknown[], videos: Video[], channelId: number) {
  const titles = new Map(videos.filter(v=>v.u_id===channelId).map(v=>[v.videoId,v.title]));
  const pairs = new Map<string,{event:ChannelEvent,tone:TitleTone}>();
  for (const [index,event] of events.entries()) {
    const rows = inputs[index];
    if (!Array.isArray(rows)) continue;
    for (const row of rows) {
      const tone = toneFor(row,event,titles);
      if (!tone) continue;
      const key = tone.videoId + tone.人物;
      const previous = pairs.get(key);
      if (!previous) pairs.set(key,{event,tone});
      else if (previous.tone.態度 !== tone.態度) {
        previous.tone.態度='無法判斷';
        previous.tone.判斷依據='證據不足';
        previous.tone.信心='低';
      }
    }
  }
  // Leave space for the {"events":...} wrapper used when verifying existingAi.
  let left = 60000 - Buffer.byteLength(JSON.stringify({events}));
  if (left < 0) throw new Error('AI result exceeds legacy TEXT budget');
  let count = 0;
  for (const {event,tone} of pairs.values()) {
    if (count >= maxPairs) break;
    const bytes = Buffer.byteLength(JSON.stringify(tone)) + (event.人物評價 ? 1 : Buffer.byteLength(',"人物評價":[]'));
    if (bytes > left) continue;
    (event.人物評價 ??= []).push(tone);
    left -= bytes;
    count++;
  }
}
