import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {NextRequest} from 'next/server';
import {securePublicHtml} from '../../../api/src/public-html-csp';
import {THEME_SCRIPT} from '../../../shared/public-render-contract';
import SiteFooter from '../components/SiteFooter';
import {proxy} from '../proxy';
import {invalidQueryRecovery} from './invalid-query-recovery';
import {invalidQueryStyle} from './query-repair';
import {NAV_GROUPS,REPORT_NAV_GROUPS,RESEARCH_LINKS} from './site-nav';

const origin='http://localhost:3100';
async function rejected(path:string){
 const response=proxy(new NextRequest(origin+path));
 assert.equal(response.status,400,path);
 const html=await response.text();
 // The gateway parses every HTML response and answers 503 to malformed markup.
 securePublicHtml(Buffer.from(html),{assets:new Map(),themeScript:THEME_SCRIPT});
 return html;
}
const main=(html:string)=>html.match(/<main[\s\S]*<\/main>/)![0];
const form=(html:string)=>main(html).match(/<form[\s\S]*?<\/form>/)?.[0]??'';
const attribute=(value:string)=>value.replaceAll('&','&amp;');

test('every rejected route keeps the site frame, its section and a working way out without scripts',async()=>{
 const footerLinks=(html:string)=>[...html.matchAll(/<nav aria-label="(?:資料與透明度|開發與來源)">[\s\S]*?<\/nav>/g)]
  .flatMap(([nav])=>[...nav.matchAll(/<a\b[^>]*?href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)].map(([,href,label])=>[href,label.replace(/<[^>]+>/g,'').replace(/\s+/g,'')]));
 const expected=footerLinks(renderToStaticMarkup(createElement(SiteFooter)));
 assert.ok(expected.length>8);
 for(const [path,section,heading,next] of [
  ['/videos?from=2026-10-11&to=2026-10-08','/videos','影片觀測','/videos'],
  ['/videos?limit=9999','/videos','影片觀測','/videos'],
  ['/videos/FixtureAa01/analytics?limit=999','/videos','影片觀測分析','/videos/FixtureAa01/analytics'],
  ['/videos/bad!/analytics','/videos','影片觀測分析','/videos'],
  ['/ai/days/990001/events','/ai/days','議題來源與分析','/ai/days'],
  ['/boards/view?from=invalid','/boards','自訂觀測看板','/boards'],
  ['/channels/8/videos?hours=0','/channels','頻道影片','/channels/8/videos'],
  ['/tags/8/videos?limit=0','/tags','分類影片','/tags/8/videos'],
 ]){
  const html=await rejected(path);
  assert.doesNotMatch(html,/<script|<button type="button"|\son\w+=|\sstyle=/,path);
  for(const {href} of [...NAV_GROUPS.flatMap(group=>group.links),...RESEARCH_LINKS])assert.ok(html.includes(`href="${attribute(href)}"`),path+' '+href);
  const sections=[...html.matchAll(/<nav [^>]*aria-label="主要導覽">([\s\S]*?)<\/nav>/g)];
  assert.equal(sections.length,2);
  const reports=REPORT_NAV_GROUPS.flatMap(group=>group.links.map(link=>attribute(link.href)));
  for(const [,section] of sections){
   const hrefs=[...section!.matchAll(/<a href="([^"]+)"/g)].map(m=>m[1]);
   assert.deepEqual(hrefs.slice(0,reports.length),reports);
   for(const {label} of REPORT_NAV_GROUPS)assert.ok(section!.includes(label));
  }
  const current=[...html.matchAll(/href="([^"]+)" aria-current="(?:page|location)"/g)].map(match=>match[1]);
  assert.ok(current.length&&current.every(href=>href===section),path+' '+current);
  assert.match(html,new RegExp(`<h1>${heading}</h1>`),path);
  assert.ok(html.includes(`href="/login?next=${encodeURIComponent(next)}"`),path);
  assert.match(html,/<form action="\/videos" role="search"[\s\S]*?name="q"/);
  assert.match(html,/<details class="menu"/);
  assert.deepEqual(footerLinks(html),expected,path);
  // Nothing loads from another origin: only explicit links may leave the site.
  assert.doesNotMatch(html.replace(/<a\b[^>]*>/g,''),/https?:/,path);
 }
 assert.doesNotMatch(invalidQueryStyle,/https?:|@import/);
});

test('one invalid condition is corrected in place while the other public conditions stay',async()=>{
 for(const [query,control] of [
  ['hours=9000','<input type="number" name="hours" min="1" max="8760"'],
  ['limit=0','<input type="number" name="limit" min="1" max="1000" value="50" required'],
  ['from=2026-02-30&to=2026-03-02','<input type="date" name="to" value="2026-03-02"'],
  ['column=bad','<select name="column"'],
  ['channelIds=x','移除來源頻道並套用'],
  ['offset=-1','從第一頁重新查詢'],
 ]){
  const repair=form(await rejected('/videos?or=12&token=private-example&'+query)),name=query.split('=')[0];
  assert.ok(repair.includes(control),query+' '+repair);
  assert.ok(repair.includes('<input type="hidden" name="or" value="12">'),query);
  assert.ok(!repair.includes(`type="hidden" name="${name}"`),query);
  assert.doesNotMatch(repair,/private-example/);
 }
 const long=form(await rejected('/videos?min=5&q='+'a'.repeat(101)));
 assert.match(long,new RegExp(`name="q" maxlength="100" value="${'a'.repeat(100)}"`));assert.match(long,/name="min" value="5"/);
 // Dropping the only condition would repeat the plain reset link.
 const only=main(await rejected('/videos?offset=-1'));assert.equal(form(only),'');assert.match(only,/<a href="\?">清除條件，重開本頁<\/a>/);
 const mixed=form(await rejected('/keywords/AI/videos?days=7&since=bogus'));assert.match(mixed,/name="days" value="7"/);assert.doesNotMatch(mixed,/bogus/);
 // The submitted correction is accepted.
 assert.equal(proxy(new NextRequest(origin+'/videos?or=12&hours=')).status,200);
});

test('the correction names the kept conditions it is sure of, next to the form',async()=>{
 const kept=(html:string)=>[...(form(html).match(/<ul aria-labelledby="kept">[\s\S]*?<\/ul>/)?.[0]??'').matchAll(/<li>(.*?)<\/li>/g)].map(match=>match[1]);
 const q='q='+encodeURIComponent('交通');
 for(const [path,expected] of [
  ['/videos?'+q+'&from=2026-10-11&to=2026-10-08&min=1500&column=viewCount',['搜尋「交通」','排序：觀看數','觀看至少 1,500']],
  ['/videos?'+q+'&column=wrong&from=2026-10-01',['搜尋「交通」','2026-10-01 至 不限迄日（台北時間）']],
  ['/videos?hours=-5&or=12,13&not=4&channelIds=8,9&limit=100',['限定頻道 #8、#9','任一分類 #12、#13','排除分類 #4','顯示 100 筆']],
  ['/keywords/AI/videos?limit=0&days=7',['往前 7 天']],
  // The path decides the channel here, and days only exists on keyword lists.
  ['/channels/8/videos?hours=0&channelId=9&days=7&min=1',['觀看至少 1']],
  // Repeated conditions and unknown parameters are not sent, so they are not named.
  ['/videos?limit=0&hours=6&min=1&min=2&token=private-example&name=private-example',['最近 6 小時']],
 ] as const){
  const html=await rejected(path);assert.deepEqual(kept(html),expected,path);assert.doesNotMatch(html,/private-example|另有條件/,path);
 }
 // A second mistake is announced instead of being listed as kept.
 for(const [query,expected] of [['hours=-5&column=bad&min=5',['觀看至少 5']],['limit=0&from=2026-10-11&to=2026-10-08',[]],['limit=0&since=2026-10-01T00:00:00.000Z&until=2026-10-02T00:00:00.000Z&hours=5',[]]] as const){
  const html=await rejected('/videos?'+query);assert.deepEqual(kept(html),expected,query);assert.match(form(html),/另有條件也需要修正/,query);
 }
 const exact='since=2026-10-01T00:00:00.000Z&until=2026-10-02T00:00:00.000Z';
 assert.deepEqual(kept(await rejected('/videos?limit=0&'+exact)),['排行精確時間窗']);
 // New hours would conflict with the exact window, so it is not promised.
 assert.deepEqual(kept(await rejected('/videos?hours=-5&'+exact)),[]);
 assert.doesNotMatch(await rejected('/videos?hours=-5'),/class="kept"/);
});

test('a short rejected number is repeated, other text is not',async()=>{
 const reason=(html:string)=>html.match(/<p id="reason">(.*?)<\/p>/)![1];
 for(const [path,value] of [['/videos?hours=-5','-5'],['/videos?limit=9999','9999'],['/videos?min=1.5','1.5'],['/videos?offset=-1','-1'],['/videos/FixtureAa01/analytics?limit=999','999']])
  assert.ok(reason(await rejected(path)).endsWith(`原本填的是 ${value}。`),path);
 for(const path of ['/videos?hours=private-example','/videos?hours='+'9'.repeat(40),'/videos?hours=1&hours=2','/videos?limit=','/videos?column=77'])
  assert.doesNotMatch(reason(await rejected(path)),/原本填的是/,path);
});

test('rejected pages stay valid HTML and never reflect private or unusable text',async()=>{
 for(const path of ['/videos?limit=0&q='+encodeURIComponent('"><script>\u0001\u0000&amp;\uFFFE交通'),'/keywords/'+encodeURIComponent('<b>&"\u0001')+'/videos?limit=0'])
  assert.doesNotMatch(await rejected(path),/<script|<b>|[\u0000-\u0008\uFFFE]/);
 const secret='private-example';
 for(const path of [`/boards/view?name=${secret}&q=${secret}&channelIds=x`,`/videos?limit=0&token=${secret}&code=${secret}`,`/ai/days/990001/events?event=${secret}&event=b`,`/videos/${secret}!/analytics?token=${secret}`,`/videos/FixtureAa01/analytics?limit=999&token=${secret}`])
  assert.ok(!(await rejected(path)).includes(secret),path);
 assert.equal(invalidQueryRecovery('/channels',{column:'no',q:'hi',or:'12',token:secret})?.href,'/channels?q=hi&or=12');
});

test('a reversed range can be swapped without forwarding unrecognized fields or a private board',async()=>{
 const html=main(await rejected('/videos?from=2026-10-11&to=2026-10-08&q=abc&min=150&token=example-private&offset=25'));
 assert.match(html,/須在開始日當天或之後/);
 assert.match(html,/href="\?q=abc&amp;min=150&amp;from=2026-10-08&amp;to=2026-10-11">對調起訖日期/);
 assert.match(html,/一併送出的條件.*對調起訖日期並套用 · 2026-10-08 至 2026-10-11.*或自行修改.*name="from".*修正並套用/s);
 assert.doesNotMatch(html,/example-private|offset=/);
 assert.match(form(await rejected('/boards/view?from=invalid')),/name="from"/);
 assert.doesNotMatch(main(await rejected('/boards/view?name=private-title&from=invalid')),/private-title|修正並套用/);
});
