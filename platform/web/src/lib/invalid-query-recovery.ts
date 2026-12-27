import {channelEventDay} from './channel-event-recovery';
import {CHANNEL_SORTS} from '../../../shared/channel-ranking';
import type {Search} from './api';
import {queryString} from './query-string';

/** Public channel-list conditions; anything else in the URL is not copied into a link. */
const CHANNEL_CONDITIONS=['q','tagid','or','not','channelIds','min','limit'];

export function invalidQueryRecovery(path:string, search:Search) {
    if (!path.startsWith('/') || path.startsWith('//') || path.includes('\\')) return null;
    if (/^\/(?:tags\/\d+\/)?channels$/.test(path) && search.column && !CHANNEL_SORTS.some(([key])=>key===search.column)) {
        return {message:'這個排序欄位不適用於頻道排行。可保留其他條件，改用預設排序。',action:'還原預設排序',href:path+queryString(search,CHANNEL_CONDITIONS)};
    }
    if (/^\/channels\/\d+\/ai\/days$/.test(path) && search.event!==undefined) {
        const day=channelEventDay(path,search);
        return {message:'無法確認頻道事件。請從每日分析重新選取事件，連結須包含來源編號、事件名稱和對應的引用位置。',action:day?`回到 ${day.date} 的事件`:'回到頻道每日分析',href:day?.href??path};
    }
    return {message:'請確認日期順序、查詢範圍與分類設定，並避免重複提交同一欄位。',action:'清除條件，重開本頁',href:path};
}
