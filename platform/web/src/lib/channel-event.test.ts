import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {ImageConfigContext} from 'next/dist/shared/lib/image-config-context.shared-runtime';
import {imageConfigDefault} from 'next/dist/shared/lib/image-config';
import config from '../../next.config';
import {ChannelEventBoard} from '../components/ai/ChannelEventBoard';
import type {ReportMeta} from '../../../api/src/contracts';
import type {ChannelEventDetail} from '../../../shared/channel-event-link';

const meta:ReportMeta={schemaVersion:1,requestedAt:'2026-12-14T00:00:00Z',updatedAt:null,timezone:'Asia/Taipei',source:'mariadb',dataset:'live',coverage:{channelId:39},warnings:[]};
const event:ChannelEventDetail={channelId:39,date:'2026-12-13',title:'頻道事件',description:'事件摘要',channelTitle:'甲台',category:'交通',angle:'通勤',camp:'無法判斷',snapshot:true,
    keywords:['捷運'],people:['人物甲'],places:['台北'],invalidReferences:1,related:[{title:'其他事件',href:'/channels/39/ai/days?pk=1&event=other',references:4}],
    videos:[{videoId:'AbCdEfGh123',title:'可核對影片',status:'本地同頻道影片'},{videoId:'AbCdEfGh124',title:null,status:'本地來源缺漏'}]};
const render=(channelEvent:ChannelEventDetail,search:Record<string,string>)=>renderToStaticMarkup(
    createElement(ImageConfigContext.Provider,{value:{...imageConfigDefault,...config.images}},
        createElement(ChannelEventBoard,{meta,path:'/channels/39/ai/days',search,data:{title:'事件',columns:[],rows:[],limit:1,offset:0,total:1,channelEvent}})));
test('channel source page offers a dated return to the originating topic and renders only verified players',()=>{
    const html=render(event,{topic:'5581:0',condition:'green'});
    assert.match(html,/href="\/ai\/days\/2026-12-13\/green#topic-5581:0"/);
    assert.match(html,/href="\/channels\/39\/ai\/days\?date=2026-12-13"/);
    assert.match(html,/頻道事件.*事件摘要.*報導角度.*通勤.*陣營描述.*無法判斷/);
    assert.ok(html.includes('href="/people/'+encodeURIComponent('人物甲')+'?date=2026-12-13"'));
    assert.match(html,/href="#event-videos">看 1 支影片/);
    assert.match(html,/id="event-videos"/);
    assert.match(html,/人物甲，查看人物動向/);
    const citations=html.slice(html.indexOf('id="event-videos"'));
    assert.match(citations,/href="\/videos\/AbCdEfGh123"[^>]*>.*可核對影片.*來源 · 甲台.*開啟影片頁.*<\/a>.*播放影片：可核對影片/s);
    assert.match(html,/href="\/videos\/AbCdEfGh123"/);
    assert.doesNotMatch(html,/href="\/videos\/AbCdEfGh124"|<iframe/);
    assert.match(html,/另有 2 則引用無法核對.*本地來源缺漏/);
    assert.match(html,/其他事件.*4 則引用/);
});
test('snapshot event pages keep the originating daily report on the return link',()=>{
    const revision='a'.repeat(64),url='/media/channels/39/'+revision+'.png';
    const html=render({...event,channelAvatar:{url,revision,width:192,height:192,cachedAt:'2026-12-14T00:00:00.000Z'}},
        {topic:'5581:0',condition:'green',daily:'5581',snapshot:'a'.repeat(64)});
    assert.ok(html.includes('src="'+url+'"'));
    assert.match(html,/href="\/ai\/days\/2026-12-13\/green\?pk=5581#topic-5581:0"/);
});
test('an event with no evidence avoids fake videos and does not trust a redirect from the query',()=>{
    const html=render({...event,videos:[],invalidReferences:0,related:[]},{topic:'#oops',condition:'//spoof.test'});
    assert.match(html,/href="\/ai\/days\/2026-12-13"/);
    assert.match(html,/這則事件沒有附上影片/);
    assert.doesNotMatch(html,/spoof.test|#oops|播放影片：/);
});
test('only verified videos show expandable, attributed tone evidence',()=>{
    const evidence={videoId:'AbCdEfGh123',name:'人物甲',excerpt:'人物甲完成交通改善',tone:'正面',confidence:'高',reason:'標題肯定',version:'title-tone-v1'} as const;
    const html=render({...event,evidence:[evidence,{...evidence,videoId:'AbCdEfGh124',excerpt:'不應呈現'}]},{});
    assert.match(html,/人物甲 · 標題語氣正面 · 信心高.*人物甲完成交通改善.*標題肯定 · title-tone-v1/);
    assert.doesNotMatch(html,/不應呈現/);
});

test('discloses original labels and separates the reported focus from the camp',()=>{
    const html=render({...event,title:'甘肅地震',category:'災害',description:'多棟房屋倒塌',angle:'無法判斷'},{});
    assert.match(html,/查看原始判讀.*報導角度 · 無法判斷.*陣營描述 · 無法判斷.*報導焦點.*地震災情.*事實報導.*不涉及政黨/);
    const quoted=render({...event,focus:'轉述提名疑慮',angle:'引述說法',camp:'泛藍',campEvidence:''},{});
    assert.match(quoted,/標題未明確表態.*陣營描述 · 泛藍.*轉述提名疑慮.*陣營描述<.*引述說法/);
});

test('the title the AI read is shown only when recorded, and called changed only when it differs',()=>{
    const cards=(analysisTitle?:string)=>render({...event,videos:[{...event.videos[0]!,analysisTitle}]},{}).replace(/<[^>]+>/g,'');
    assert.match(cards('當時的標題'),/可核對影片標題已變更 · AI 分析當時：當時的標題/);
    assert.match(cards('當時的標題'),/當時標題取自 AI 分析時讀取的紀錄/);
    assert.match(cards('可核對影片'),/與 AI 分析當時的標題相同/);
    assert.doesNotMatch(cards('可核對影片'),/已變更/);
    assert.match(cards(),/AI 分析當時標題：未保存/);assert.doesNotMatch(cards(),/已變更|當時的標題相同/);
    assert.match(cards(),/標題可能與 AI 分析時不同/);
});
