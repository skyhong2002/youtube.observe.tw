import {createHash} from 'node:crypto';
import type {Connection} from 'mysql2/promise';
import {describe, expect, it} from 'vitest';
import {eventSchema,normalizeInput,promptVersion,validateResult,type ChannelEvent,type Plan,type Video} from '../src/contracts.js';
import {planAi} from '../src/planner.js';
import {existingAi,sourceIdentity} from '../src/runner.js';
import {GatewayProvider} from '../src/provider.js';

const input = normalizeInput({kind:'channel',channelId:39,from:'2026-12-13 00:00:00',to:'2026-12-13 23:59:59'});
const video = {pk:'10',u_id:39,videoId:'ABCDEfghij1',title:'王小明表現亮眼',publishedAt:input.from,viewCount:'10'};
const event:ChannelEvent = {事件:'競賽',描述:'運動會',角度:'無法判斷',陣營:'無法判斷',分類:'體育',關鍵字:[],人物:['王小明'],地名:[],類型:[],videoId:[video.videoId]};
const positive = {人物:'王小明',videoId:video.videoId,態度:'正面',信心:'高',判斷依據:'標題肯定',原文:video.title};
const bounds = {min:1,max:5};
function plan(source:Video[]=[video]):Plan {
  return {input,table:'urt_channel_ai',key:{},source,sourceCount:source.length,omitted:0,bounds,prompt:'',schema:eventSchema('channel',bounds),blocked:null};
}
function parse(rows:unknown, source:Video[]=[video], base=event) {
  const content = JSON.stringify({events:[{...base,人物評價:rows}]});
  return validateResult(content,plan(source))[0] as ChannelEvent;
}

describe('channel title tone evidence',()=>{
  it('keeps a versioned, literal title excerpt and round-trips without data loss',()=>{
    const stored = parse([{...positive,版本:'spoofed'}]);
    expect(stored.人物評價).toEqual([{...positive,版本:'title-tone-v1',標題雜湊:createHash('sha256').update(video.title).digest('base64url')}]);
    expect(parse(stored.人物評價)).toEqual(stored);
    expect(parse(undefined)).toEqual(event);
    expect(parse([])).toEqual(event);
    expect(parse('無')).toEqual(event);
  });

  it('drops unsupported references, bad enums and name-only excerpts without losing a valid event',()=>{
    const other = {...video,videoId:'ABCDEfghij2',pk:'11'};
    const bad = [null,1,{人物:'王小明'},...[
      {人物:'小明'}, {videoId:other.videoId}, {videoId:video.videoId.toLowerCase()},
      {原文:'王小明表現差勁'}, {原文:'表現亮眼'}, {原文:'王小明'}, {信心:'很高'}, {判斷依據:'標題批評'},
      {判斷依據:'toString'}, {態度:'正'},
    ].map(r=>({...positive,...r}))];
    expect(parse(bad,[video,other])).toEqual(event);
    expect(parse([positive],[{...video,u_id:38}])).toEqual(event);
    expect(parse([{...positive,人物:'小明'}],[video],{...event,人物:['小明','王小明']})).not.toHaveProperty('人物評價');
  });

  it('treats attributed words, questions and low confidence as unknown even if the excerpt hides the speaker',()=>{
    for (const title of ['教練稱讚王小明表現亮眼','記者會：王小明表現亮眼','王小明表現亮眼？','對手批王小明表現亮眼只是運氣']) {
      expect(parse([positive],[{...video,title}]).人物評價?.[0]).toMatchObject({態度:'無法判斷',信心:'低'});
    }
    const factual = {...positive,態度:'中立',判斷依據:'事實陳述',原文:'大批民眾出席王小明的餐會'};
    expect(parse([factual],[{...video,title:'12:30 '+factual.原文}]).人物評價?.[0].態度).toBe('中立');
    expect(parse([{...positive,信心:'低'}]).人物評價?.[0]).toMatchObject({態度:'無法判斷',判斷依據:'證據不足'});
  });

  it('allows separate people on one title and deduplicates conflicting pairs across events',()=>{
    const title = '王小明表現亮眼 林小華失誤連連';
    const negative = {...positive,人物:'林小華',原文:'林小華失誤連連',態度:'負面',判斷依據:'標題批評'};
    const rows = parse([positive,negative,positive],[{...video,title}],{...event,人物:['王小明','林小華']});
    expect(rows.人物評價?.map(t=>t.態度)).toEqual(['正面','負面']);
    const content = JSON.stringify({events:[
      {...event,人物評價:[positive]},
      {...event,事件:'賽後花絮',人物評價:[{...positive,態度:'混合',判斷依據:'褒貶並陳'}]},
    ]});
    const all = validateResult(content,plan()) as ChannelEvent[];
    expect(all).toHaveLength(2);
    expect(all.flatMap(e=>e.人物評價??[]).map(t=>t.態度)).toEqual(['無法判斷']);
  });

  it('bounds projected evidence even when a gateway exceeds the requested sample count and byte limit',()=>{
    const videos = Array.from({length:135},(_,i)=>({...video,pk:String(i),videoId:String(i).padStart(11,'0'),title:video.title+'勝'.repeat(110)}));
    const rows = videos.map(v=>({...positive,videoId:v.videoId,原文:v.title}));
    expect(Buffer.byteLength(JSON.stringify(rows))).toBeGreaterThan(60000);
    const stored = parse(rows,videos,{...event,videoId:videos.map(v=>v.videoId)});
    expect(stored.videoId).toHaveLength(135);
    expect(stored.人物評價).toHaveLength(100);
    expect(Buffer.byteLength(JSON.stringify({events:[stored]}))).toBeLessThanOrEqual(60000);
    expect(parse(stored.人物評價,videos,{...event,videoId:stored.videoId})).toEqual(stored);
  });

  it('uses a fresh channel journal identity without invalidating old missing-only or daily snapshots',async()=>{
    const p = plan();
    const version='yt-ai-v2',model='sky-quality',old=sourceIdentity(p,model,version);
    expect(sourceIdentity(p,model)).not.toBe(old);
    expect(promptVersion('daily')).toBe(version);
    expect(promptVersion('hourly')).toBe(version);
    const db={query:async(sql:string)=>[sql.includes('ts_ai_runs')
      ? [{input_sha256:old,input_json:JSON.stringify({plan:p,model,version})}]
      : [{pk:42,result_json:JSON.stringify([event])}]]} as unknown as Connection;
    expect(await existingAi(db,p)).toMatchObject({pk:42});
  });

  it('adds one strict channel field in the same call and keeps its evidence out of other workflows',async()=>{
    const db={query:async(sql:string)=>[sql.includes('COUNT(')?[{n:120}]:[video]]} as unknown as Connection;
    const p=await planAi(db,input);
    expect(p.prompt).toContain('轉述或引言');
    const sent:Record<string,any>[]=[];
    const gateway=new GatewayProvider({OPENAI_API_KEY:'fake'},async(_url,init)=>{
      sent.push(JSON.parse(String(init?.body)));
      return Response.json({model:'fixture',choices:[{finish_reason:'stop',message:{content:'{}'}}]});
    });
    await gateway.complete(p);
    expect(sent).toHaveLength(1);
    expect(sent[0].model).toBe('sky-fast');
    expect(sent[0]).not.toHaveProperty('max_completion_tokens');
    expect(sent[0].response_format.json_schema.schema.properties.events.items.required).toContain('人物評價');
    expect(JSON.stringify(eventSchema('hourly',bounds))).not.toContain('人物評價');
    const dailyDb={query:async(sql:string)=>[sql.includes('COUNT(')?[{n:1}]:[
      {pk:'1',u_id:39,title:'測試',result_json:JSON.stringify([parse([positive])])},
    ]]} as unknown as Connection;
    const daily=await planAi(dailyDb,{kind:'daily',from:input.from,to:input.to,condition:'green'});
    expect(daily.prompt).toContain('競賽');
    expect(JSON.stringify(daily)).not.toContain('人物評價');
  });
});
