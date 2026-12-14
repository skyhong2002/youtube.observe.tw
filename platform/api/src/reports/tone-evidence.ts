import {createHash} from 'node:crypto';
import type {Row} from '../db/client.js';
import {mediaToneReasons, mediaTones, type MediaTone, type PeopleEvent, type ToneEvidence} from '../../../shared/people.js';
import {object,text} from './normalize.js';

/** For published TypeScript output only. Callers must verify source ownership and the
 * current title of every cited video before passing it to this evidence reader. */
export function validatedEvidence(event: Pick<PeopleEvent,'people'|'videos'>, raw: Row): ToneEvidence[] {
    if (!Array.isArray(raw.人物評價)) return [];
    const evidence: ToneEvidence[] = [];
    for (const item of raw.人物評價) {
        const row = object(item);
        const name = text(row.人物), videoId = text(row.videoId);
        const tone = text(row.態度) as MediaTone, confidence = row.信心;
        const excerpt = text(row.原文), reason = text(row.判斷依據);
        if (row.版本 !== 'title-tone-v1' || !event.people.includes(name) || !mediaTones.includes(tone)
            || (confidence !== '高' && confidence !== '中' && confidence !== '低')
            || !Object.hasOwn(mediaToneReasons,reason) || mediaToneReasons[reason as keyof typeof mediaToneReasons] !== tone
            || (confidence === '低' && tone !== '無法判斷')
            || !excerpt.includes(name) || !/[\p{L}\p{N}]/u.test(excerpt.replaceAll(name,'')) || [...excerpt].length > 120
            || !event.videos.some(v => v.videoId === videoId && v.title.includes(excerpt)
                && row.標題雜湊 === createHash('sha256').update(v.title).digest('base64url'))) continue;
        evidence.push({name, videoId, tone, confidence, excerpt, reason, version:'title-tone-v1'});
    }
    return evidence;
}
