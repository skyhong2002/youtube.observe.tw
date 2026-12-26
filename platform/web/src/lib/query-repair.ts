import { SEARCH_MAX_LENGTH } from "../../../shared/report-limits";
import { count } from "./format";
import { listConditions, videoSorts } from "./list-summary";
import { reportFamilyIndex } from "./report-family-index";
import { reportRequestStatus, type InvalidRequest, type QueryRepair } from "./request-status";
import { decodeReportSegments, resolveRoute } from "./routes";
import { REPORT_NAV_GROUPS, navigationMatch, RESEARCH_LINKS, type NavLink } from "./site-nav";

/** Escape for HTML text and quoted attributes. Control characters and noncharacters are parse
 * errors even when escaped, and the gateway refuses HTML with any parse error, so they go. */
const clean=(value:string)=>value.replace(/[\p{Cc}\p{Noncharacter_Code_Point}]/gu,'');
const escape=(value:string)=>clean(value)
    .replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');

/** Carry only known public list controls across a correction. Never carry
 * unknown parameters (including credentials), tracking IDs, or board fields. */
function carried(url:URL, exclude:readonly string[]):[string,string][] {
    if(!/^\/(?:videos|channels\/\d+\/videos|tags(?:\/\d+)?\/videos|keywords\/[^/]+\/videos)\/?$/.test(url.pathname))return [];
    const keys=['q','column','channelId','channelIds','tagid','or','not','min','from','to','hours','limit','since','until','rankingPool'];
    if(url.pathname.startsWith('/keywords/'))keys.push('days');
    return keys.flatMap(name=>{
        if(exclude.includes(name))return [];
        const values=url.searchParams.getAll(name);
        if(values.length!==1||!values[0]||values[0].length>256)return [];
        const value=clean(values[0]);
        return value?[[name,value] as [string,string]]:[];
    });
}
export const repairInputs=(url:URL, exclude:readonly string[])=>
    carried(url,exclude).map(([name,value])=>`<input type="hidden" name="${name}" value="${escape(value)}">`).join('');

/** The carried conditions in words. Only those the list will certainly apply are named: each must
 * pass the same check as the request, and conditions that depend on another field are left out
 * while that field is wrong, in conflict or still being corrected. */
export function keptConditions(url:URL, exclude:readonly string[]) {
    const entries=carried(url,exclude);
    const accepted=(some:[string,string][])=>{const next=new URL(url.pathname,url);next.search=new URLSearchParams(some).toString();return !reportRequestStatus(next);};
    const exact=['since','until','rankingPool'],calendar=['from','to','hours','days'];
    const window=entries.some(([name])=>name==='since'||name==='until');
    const mixed=window&&entries.some(([name])=>calendar.includes(name));
    const undecided=window&&exclude.some(name=>calendar.includes(name));
    const groups=[exact,['from','to']];
    const search=Object.fromEntries(entries.filter(([name])=>{
        if((mixed||undecided)&&exact.includes(name)||mixed&&calendar.includes(name))return false;
        // A channel's own video list takes the channel from its path and ignores this field.
        if(name==='channelId'&&url.pathname.startsWith('/channels/'))return false;
        const group=groups.find(names=>names.includes(name))??[name];
        return accepted(entries.filter(([other])=>group.includes(other)));
    }));
    const {q,column,limit,...rest}=search;
    const ids=(value:string)=>'#'+[...new Set(value.split(',').map(Number))].join('、#');
    const conditions=[
        q?.trim()&&`搜尋「${q}」`,
        column&&'排序：'+videoSorts.find(([key])=>key===column)![1],
        ...listConditions(rest,undefined,url.pathname.startsWith('/keywords/')?url.pathname:'/videos'),
        rest.or&&'任一分類 '+ids(rest.or),rest.tagid&&'同時符合分類 '+ids(rest.tagid),rest.not&&'排除分類 '+ids(rest.not),
        limit&&`顯示 ${count(Number(limit))} 筆`,
    ].filter((text):text is string=>!!text);
    // These are sent as well and will be refused again, whatever is entered now.
    return {conditions,more:!accepted(entries)};
}

/** The rejected number itself, when it is short and plainly a number. Any other text is not repeated. */
function rejectedNumber(url:URL, repair:QueryRepair|undefined) {
    const name=repair?.kind==='number'?repair.name:repair?.kind==='drop'&&['offset','channelId'].includes(repair.names[0]!)?repair.names[0]!:'';
    const values=name?url.searchParams.getAll(name):[];
    return values.length===1&&/^[+-]?\d{1,16}(?:\.\d{1,6})?$/.test(values[0]!)?`原本填的是 ${values[0]}。`:'';
}

/** A native GET form for the one rejected condition. It submits to the same path without
 * `offset`, so the corrected query starts at its first page. */
function repairForm(url:URL, repair:QueryRepair|undefined) {
    if(!repair)return '';
    const single=(name:string)=>{const values=url.searchParams.getAll(name);return values.length===1?values[0]!:'';};
    const form=(names:string[],fields:string,action='修正並套用')=>{
        const {conditions,more}=keptConditions(url,names);
        const kept=conditions.length||more?`<div class="kept">${conditions.length?`<p id="kept">一併送出的條件</p><ul aria-labelledby="kept">${conditions.map(text=>`<li>${escape(text)}</li>`).join('')}</ul>`:''}${more?'<p>另有條件也需要修正，送出後會再提示。</p>':''}</div>`:'';
        return `<form method="get" class="repair">${repairInputs(url,names)}${kept}${fields}<button class="primary">${action}</button></form>`;
    };
    if(repair.kind==='drop')return repairInputs(url,repair.names)?form(repair.names,'',repair.action):'';
    if(repair.kind==='number'){
        const {name,label,min,max}=repair;
        return form([name],`<label>${label}<input type="number" name="${name}" min="${min}" max="${max}" ${name==='limit'?'value="50" required':`placeholder="${min}–${max}"`} aria-describedby="reason">${name==='limit'?'':'<span>留空送出會取消這項限制，其他條件保留</span>'}</label>`);
    }
    if(repair.kind==='dates'){
        const [from,to]=['from','to'].map(name=>{const value=single(name);return /^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().startsWith(value)?value:'';}) as [string,string];
        const required=from&&to?' required':'';
        const inverted=from&&to&&from>to;
        const swap=new URLSearchParams([...carried(url,['from','to']),['from',to],['to',from]]);
        const fields=[['from','開始日期',from],['to','結束日期',to]].map(([name,label,value])=>
            `<label>${label}${value?'（'+value+'）':''}<input type="date" name="${name}" value="${value}"${required} aria-describedby="reason">${inverted&&name==='to'?'<span>須在開始日當天或之後</span>':''}</label>`).join('');
        const shortcut = inverted
            ? `<div class="swap"><a class="primary" href="?${escape(swap.toString())}">對調起訖日期並套用 · ${to} 至 ${from}</a><span>或自行修改下方日期（台北時間）</span></div>`
            : '';
        return form(['from','to'],shortcut+fields);
    }
    if(repair.kind==='sort')return form(['column'],`<label>排序<select name="column" aria-describedby="reason">${videoSorts.map(([key,label])=>`<option value="${key}">${label}</option>`).join('')}</select></label>`);
    const query=single('q').slice(0,SEARCH_MAX_LENGTH).replace(/[\ud800-\udbff]$/,'');
    return form(['q'],`<label>搜尋文字<input type="search" name="q" maxlength="${SEARCH_MAX_LENGTH}" value="${escape(query)}" aria-describedby="reason"></label>`);
}

/* The page below repeats SiteHeader and SiteFooter without scripts: React components cannot run
 * in the proxy. query-repair.test.ts compares its links with the real navigation and footer. */
const icon=(paths:string,size=18,name='')=>`<svg${name&&` class="${name}"`} viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const SEARCH='<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>', CLOSE='<path d="m6 6 12 12M6 18 18 6"/>';
const FOOTER:[string,[string,string][]][]=[
    ['資料與透明度',[['/about','資料來源與計算方式'],['/vocabulary','共同標籤詞彙'],['/compare/titles','影片標題用語比較'],['/live/walls/news','直播電視牆'],['/about/brand','有影儀表板識別'],['/observe','本站流量'],['/observe/opt-out','停用網站分析']]],
    ['開發與來源',[['/api','API 文件與狀態'],['https://github.com/skyhong2002/youtube-board/issues','問題回報'],['https://tag.observe.tw','新文易數'],['https://youtube.board.tw','舊版 YouTube Board']]],
];
const NEW_TAB='target="_blank" rel="noopener noreferrer"', NEW_TAB_NOTE='<span aria-hidden="true">↗</span><span class="sr-only">（另開新視窗）</span>';
const footer=`<footer><details class="method wrap"><summary><span>本頁的資料來源與計算方式 <span class="info" aria-hidden="true">ⓘ</span></span>${icon('<path d="m6 9 6 6 6-6"/>',16)}</summary>
<p>這次查詢在讀取資料前就已停止，因此本頁沒有任何觀測數字。本站數據來自 YouTube 公開資料與定時觀測，只涵蓋納入名單的頻道與影片，日期採台北時間（UTC+8）。</p><p><a href="/about">完整的資料來源與計算方式 →</a></p></details>
<div class="band"><div class="wrap"><div class="columns"><div><a class="mark large" href="/" aria-label="有影儀表板 首頁"></a><p class="tagline">看見影片，也看見公共議題。</p><p class="about">延續 YouTube Board 的資料觀測，<span>追蹤頻道、直播與事件脈絡。</span></p>
<div class="pills"><a href="/feeds/videos.xml">${icon('<path d="M5 11a8 8 0 0 1 8 8M5 5a14 14 0 0 1 14 14M6 19h.01"/>',15)}RSS</a><a href="https://github.com/skyhong2002/youtube-board" ${NEW_TAB}><svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-3.2 19.5c.5.1.7-.2.7-.5v-1.7c-2.8.6-3.4-1.3-3.4-1.3-.5-1.2-1.1-1.5-1.1-1.5-.9-.6.1-.6.1-.6 1 .1 1.5 1 1.5 1 .9 1.6 2.4 1.1 2.9.8.1-.7.4-1.1.6-1.3-2.2-.3-4.6-1.1-4.6-5a3.9 3.9 0 0 1 1-2.7c-.1-.3-.5-1.3.1-2.7 0 0 .8-.3 2.8 1a9.6 9.6 0 0 1 5 0c1.9-1.3 2.8-1 2.8-1 .6 1.4.2 2.4.1 2.7a3.9 3.9 0 0 1 1 2.7c0 3.9-2.4 4.7-4.6 5 .4.3.7.9.7 1.9V21c0 .3.2.6.7.5A10 10 0 0 0 12 2Z"/></svg>GitHub<span class="sr-only">（另開新視窗）</span></a></div></div>
<div class="links">${FOOTER.map(([label,links])=>`<nav aria-label="${label}"><h2>${label}</h2><ul>${links.map(([href,text])=>`<li>${href.startsWith('/')?`<a href="${href}">${text}</a>`:`<a href="${href}" ${NEW_TAB}>${text}${NEW_TAB_NOTE}</a>`}</li>`).join('')}</ul></nav>`).join('')}</div></div>
<div class="rights"><p>© 2026 有影儀表板 · 影片、標題與圖片著作權屬原作者；頻道數據依來源觀測記錄。</p><a href="#top">回到頂端${icon('<path d="M12 19V5m0 0-6 6m6-6 6 6"/>',13)}</a></div></div></div></footer>`;

function header(pathname:string, q:string, next:string) {
    const link=({href,label,short}:Pick<NavLink,'href'|'label'>&{short?:string})=>{
        const current=navigationMatch(pathname,href);
        return `<a href="${escape(href)}"${current?` aria-current="${current}"`:''}${short&&short!==label?` title="${label}"`:''}>${short??label}</a>`;
    };
    const search=`<form action="/videos" role="search" aria-label="影片搜尋"><input type="search" name="q" aria-label="搜尋影片標題與描述" placeholder="搜尋影片" maxlength="${SEARCH_MAX_LENGTH}" value="${escape(q)}" required><button aria-label="搜尋">${icon(SEARCH)}</button></form>`;
    const tools=RESEARCH_LINKS.map(link).join('');
    return `<header id="top"><div class="bar wrap"><a class="mark" href="/" aria-label="有影儀表板 首頁"></a>
<nav class="wide sections" aria-label="主要導覽">${REPORT_NAV_GROUPS.map(group=>`<div role="group" aria-label="${group.label}">${group.links.map(link).join('')}</div>`).join('')}</nav>
<details class="wide tools" name="site-menu"><summary>工具 <span aria-hidden="true">▾</span></summary><nav class="panel" aria-label="研究工具">${tools}</nav></details>
<div class="wide find">${search}</div>
<details class="find-toggle" name="site-menu"><summary aria-label="搜尋影片">${icon(SEARCH,20,'closed')}${icon(CLOSE,20,'opened')}</summary><div class="panel">${search}</div></details>
<div class="account"><input type="checkbox" id="theme" class="sr-only" aria-label="切換這一頁的深淺色"><label for="theme" title="切換這一頁的深淺色">${icon('<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',18,'moon')}${icon('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',18,'sun')}</label><a href="/login?${escape(new URLSearchParams({next}).toString())}">登入</a></div>
<details class="menu" name="site-menu"><summary aria-label="導覽選單">${icon('<path d="M4 6h16M4 12h16M4 18h16"/>',22,'closed')}${icon(CLOSE,22,'opened')}</summary><nav class="panel" aria-label="主要導覽">${REPORT_NAV_GROUPS.map(group=>`<p>${group.label}</p><div>${group.links.map(link).join('')}</div>`).join('')}<p>研究工具</p><div>${tools}</div></nav></details>
</div></header>`;
}

/** The complete HTTP 400 document. Of the request it shows only the public path and, on video
 * lists, the known public conditions; board conditions are the reader's own and are never shown. */
export function invalidQueryPage(url:URL, invalid:InvalidRequest) {
    const path=url.pathname.replace(/\/$/,''), boards=path.startsWith('/boards');
    const title=boards?(path==='/boards'?'我的看板':'自訂觀測看板')
        :resolveRoute(decodeReportSegments(path.slice(1).split('/'))??[])?.title??'觀測報表';
    const back=invalid.backHref==='/ai/days'?{href:'/ai/days',text:'回到 AI 每日摘要'}
        :boards?{href:'/boards',text:'管理我的看板'}
        :(index=>index&&{href:index.href,text:'回到'+index.label})(reportFamilyIndex(path));
    // Neither a board nor a path that needs its query can be reopened by clearing the query.
    const reopen=!boards&&!invalid.backHref;
    const queries=url.searchParams.getAll('q');
    const q=path==='/videos'&&queries.length===1&&queries[0]!.length<=SEARCH_MAX_LENGTH?queries[0]!:'';
    return `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>篩選條件無效 - 有影儀表板</title><style>${invalidQueryStyle}</style></head>
<body><a class="skip" href="#main">跳至主要內容</a>${header(path,q,reopen?path:back?.href??'/')}
<main id="main" class="wrap" tabindex="-1"><h1>${escape(title)}</h1>
<section class="card" aria-labelledby="problem"><h2 id="problem">篩選條件無效</h2><p id="reason">${escape(invalid.message+rejectedNumber(url,invalid.repair))}</p>${repairForm(url,invalid.repair)}
<nav class="actions" aria-label="重新查詢">${reopen?'<a href="?">清除條件，重開本頁</a>':''}${back?`<a href="${back.href}">${back.text}</a>`:''}<a href="/">回到總覽</a></nav></section></main>
${footer}</body></html>`;
}

/** Colours and sizes follow globals.css, SiteHeader, StatusCard and SiteFooter. Without scripts
 * the saved theme cannot be read, so the page follows the system until its switch is used. */
export const invalidQueryStyle = `
:root{color-scheme:light dark;--bg:light-dark(#fff,#0a0a0a);--fg:light-dark(#171717,#ededed);--panel:light-dark(#fff,#18181b);--muted:light-dark(#52525c,#9f9fa9);--soft:light-dark(#3f3f46,#d4d4d8);--line:light-dark(#e4e4e7,#27272a);--edge:light-dark(#d4d4d8,#3f3f46);--hover:light-dark(#f4f4f5,#27272a);--field:light-dark(#fafafa,#18181b);--brand:light-dark(#c10007,#ff6467);--accent:light-dark(#b91c1c,#f87171);--on:light-dark(#9f0712,#ffa2a2);--on-bg:light-dark(#fef2f2,#460809);--fill:light-dark(#c10007,#e7000b);--fill-hover:light-dark(#9f0712,#c10007);--mark:url(/brand/wordmark-light.svg);--moon:block;--sun:none}
@media(prefers-color-scheme:light){:root:has(#theme:checked){color-scheme:dark;--mark:url(/brand/wordmark-dark.svg);--moon:none;--sun:block}}
@media(prefers-color-scheme:dark){:root{--mark:url(/brand/wordmark-dark.svg);--moon:none;--sun:block}:root:has(#theme:checked){color-scheme:light;--mark:url(/brand/wordmark-light.svg);--moon:block;--sun:none}}
*{box-sizing:border-box}
body{display:flex;flex-direction:column;min-height:100vh;margin:0;background:var(--bg);color:var(--fg);font:16px/1.5 "PingFang TC","Noto Sans TC","Noto Sans CJK TC","Microsoft JhengHei",system-ui,sans-serif;-webkit-font-smoothing:antialiased;overflow-wrap:anywhere}
a{color:inherit;text-decoration:none}h1,h2,p,ul{margin:0;padding:0}ul{list-style:none}input,button,select{font:inherit;color:inherit}button,summary,label[for]{cursor:pointer}
summary{list-style:none}summary::-webkit-details-marker{display:none}
:focus-visible{outline:3px solid var(--accent);outline-offset:3px}main:focus{outline:0}
.wrap{width:100%;max-width:72rem;margin-inline:auto;padding-inline:1rem}
.sr-only{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.skip{position:fixed;top:-100px;left:1rem;z-index:40;padding:1rem;background:var(--panel)}.skip:focus{top:0}
.mark{display:block;flex:none;width:167.5px;max-width:calc(100vw - 14.25rem);height:2rem;background:var(--mark) left center/contain no-repeat}.mark.large{width:230px;max-width:100%;height:2.75rem}
header{position:sticky;top:0;z-index:30;border-bottom:1px solid light-dark(#d4d4d8,#27272a);background:var(--bg);font-size:.875rem;line-height:1.25rem}
.bar{display:flex;align-items:center;gap:.5rem;min-height:3.75rem;padding-block:.5rem}
.wide{display:none}.sections a,.tools summary,.panel a{display:flex;align-items:center;padding-inline:.5rem;border-radius:.375rem;color:var(--muted)}
.panel a{min-height:2.75rem;color:var(--soft)}.sections a,.tools summary{min-height:2.5rem;gap:.25rem;white-space:nowrap}
header :is(nav a,summary,label,.account a):hover{background:var(--hover);color:var(--fg)}
header nav a[aria-current]{background:var(--on-bg);color:var(--on);font-weight:600;box-shadow:inset 0 -2px var(--accent)}
.find-toggle{margin-left:auto}.find-toggle summary,.menu summary{display:flex;align-items:center;justify-content:center;width:2.5rem;height:2.5rem;border-radius:.375rem;color:var(--soft)}
.opened,[open]>summary .closed{display:none}[open]>summary .opened{display:block}
.panel{position:absolute;inset:100% 0 auto;max-height:calc(100dvh - 4rem);overflow-y:auto;padding:.75rem;border-bottom:1px solid var(--line);background:var(--bg);box-shadow:0 10px 15px -3px #0000001a}
.panel p{padding:0 .5rem;font-size:.75rem;font-weight:500;color:var(--muted)}.panel div{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.25rem;margin-top:.25rem}.panel div:has(>a:nth-child(3):last-child){grid-template-columns:repeat(3,minmax(0,1fr))}.menu .panel a{justify-content:center;background:var(--field);padding-inline:.25rem}.panel div+p{margin-top:.75rem;padding-top:.5rem;border-top:1px solid var(--line)}
header form{display:flex;align-items:center;border:1px solid var(--edge);border-radius:.375rem;background:var(--field)}header form:focus-within{border-color:var(--fill)}
header form input{flex:1;min-width:0;height:2.5rem;padding:0 0 0 .75rem;border:0;background:none;font-size:1rem;outline:0}header form button{display:flex;align-items:center;justify-content:center;flex:none;width:2.5rem;height:2.5rem;padding:0;border:0;background:none;color:var(--muted)}header form button:hover{color:var(--brand)}
.account{display:flex;align-items:center;gap:.25rem;color:var(--soft)}.account label{padding:.5rem;border-radius:.375rem}.account a{padding:.375rem .5rem;border-radius:.375rem;white-space:nowrap}#theme:focus-visible+label{outline:3px solid var(--accent)}.moon{display:var(--moon)}.sun{display:var(--sun)}
main{flex:1;padding-block:1.5rem}h1{padding-bottom:.75rem;border-bottom:1px solid var(--line);font-size:1.5rem;font-weight:600;line-height:2rem;letter-spacing:-.025em}
.card{max-width:42rem;margin:2rem auto;padding:1.75rem 1.5rem;border:1px solid var(--line);border-top:4px solid light-dark(#e7000b,#f00);border-radius:.75rem;background:var(--panel);text-align:center}
.card h2{font-size:1.25rem;font-weight:700;line-height:1.75rem;letter-spacing:-.025em}#reason{max-width:28rem;margin:.75rem auto 0;font-size:.9375rem;line-height:1.625;color:var(--muted);text-wrap:pretty}
.repair:has(.swap){align-items:start}.repair:has(.swap) button{margin-top:1.5rem}.swap{flex-basis:100%;display:grid;justify-items:center;gap:1rem;font-size:.8125rem;color:var(--muted)}
.swap a{flex-wrap:wrap;text-wrap:balance}.repair:has(.swap) button.primary{background:var(--field);color:var(--fg);border-color:var(--edge)}.repair:has(.swap) button.primary:hover{background:var(--hover)}
.repair,.actions{display:flex;flex-wrap:wrap;align-items:end;justify-content:center;gap:.75rem;margin-top:1.25rem}
.kept{flex:0 0 100%;min-width:0;font-size:.8125rem;line-height:1.25rem;color:var(--muted)}.kept ul{display:flex;flex-wrap:wrap;justify-content:center;gap:.375rem;margin-top:.375rem}.kept li{min-width:0;padding:.125rem .625rem;border:1px solid var(--line);border-radius:.375rem;background:var(--field);color:var(--fg)}.kept ul+p{margin-top:.375rem}
.repair label{display:grid;gap:.375rem;min-width:0;font-size:.75rem;font-weight:500;color:var(--muted);text-align:left}.repair :is(input,select){min-width:9rem;max-width:100%;min-height:2.75rem;padding:.375rem .75rem;border:1px solid var(--edge);border-radius:.375rem;background:var(--bg);color:var(--fg);font-size:1rem;font-weight:400}
.primary,.actions a{display:inline-flex;align-items:center;justify-content:center;min-height:2.75rem;padding:.375rem 1rem;border:1px solid var(--edge);border-radius:.375rem;font-size:.875rem;line-height:1.25rem}.actions a:hover{background:var(--hover)}
.primary,h2+p+.actions a:first-child{border-color:transparent;border-radius:99px;background:var(--fill);color:#fff;font-weight:500}.primary:hover,h2+p+.actions a:first-child:hover{background:var(--fill-hover)}
footer{margin-top:3.5rem;font-size:.875rem;color:var(--muted)}footer a:hover{color:var(--brand)}
.method summary{display:flex;align-items:center;justify-content:space-between;gap:1rem;padding-block:1rem;border-top:1px solid var(--line);font-weight:500;color:var(--fg)}.method summary:hover{color:var(--brand)}.method[open]>summary svg{rotate:180deg}.info{font-size:.75rem;color:var(--brand)}
.method p{max-width:48rem;padding-bottom:.625rem;font-size:.8125rem;line-height:1.9}.method a{color:var(--brand);text-decoration:underline;text-underline-offset:2px}
.band{margin-top:2.5rem;padding:3rem 0 1.5rem;background:var(--field)}.columns{display:grid;gap:2.5rem}.tagline{margin-top:1.25rem;font-size:1rem;font-weight:500;color:var(--fg)}.about{margin-top:.375rem;line-height:1.75rem}.about span{white-space:nowrap}
.pills{display:flex;flex-wrap:wrap;gap:.5rem;margin-top:1.25rem}.pills a{display:inline-flex;align-items:center;gap:.375rem;min-height:2.25rem;padding-inline:.75rem;border:1px solid var(--edge);border-radius:99px;background:var(--panel);color:var(--soft);font-size:.8125rem}.pills a:hover{border-color:var(--brand)}
.links{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:2rem 1.5rem}.links h2{margin-bottom:.625rem;font-size:.75rem;font-weight:600;line-height:1rem;letter-spacing:.025em;color:var(--fg)}.links li+li{margin-top:.125rem}.links a{display:inline-flex;align-items:center;min-height:2rem;padding-block:.125rem}.links a:hover{text-decoration:underline;text-underline-offset:4px}.links [aria-hidden]{margin-left:.125rem;color:#9f9fa9}
.rights{display:flex;flex-direction:column;gap:.75rem;margin-top:3rem;padding-top:1.25rem;border-top:1px solid var(--line);font-size:.75rem;line-height:1.5rem}.rights a{display:inline-flex;align-items:center;gap:.25rem;align-self:start;min-height:2rem;white-space:nowrap}
@media(max-width:39.99rem){.repair:has(.swap) button{margin-top:0}.repair :is(label,input,select,.primary){width:100%}}
@media(min-width:40rem){.card{padding:2.25rem 2.5rem}.panel div{grid-template-columns:repeat(3,minmax(0,1fr))}.links{max-width:28rem;column-gap:4rem}.rights{flex-direction:row;align-items:center;justify-content:space-between}.rights a{align-self:auto}}
@media(min-width:64rem){.bar{gap:.75rem}.wide{display:block}.find-toggle,.menu{display:none}.bar>.mark{max-width:none;margin-right:.5rem}.sections,.sections>div{display:flex;gap:.25rem}.sections>div+div{padding-left:.25rem;border-left:1px solid var(--line)}.sections a{justify-content:center;padding-inline:.375rem}.tools{position:relative;margin-left:-.5rem}.tools .panel{inset:100% 0 auto auto;width:14rem;margin-top:.5rem;padding:.5rem;border:1px solid var(--line);border-radius:.5rem}.tools[open]>summary{background:var(--hover)}.find{width:9rem;margin-left:auto}header form input{font-size:.875rem}.columns{grid-template-columns:minmax(0,1fr) auto;gap:5rem}.links{max-width:none}}
@media(min-width:80rem){.sections a{padding-inline:.75rem}.find{width:11rem}}
`;
