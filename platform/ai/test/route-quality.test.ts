import {describe,expect,it} from 'vitest';
import {GatewayProvider} from '../src/provider.js';
import {periodTopics} from '../src/period.js';
import type {DailySource} from '../src/daily-source.js';

const request=(kind:string)=>({input:{kind},schema:{type:'object'},prompt:'fixture'});
function gateways(status:(alias:string,host:string)=>number,disable=false) {
 const sent:{model:string;max_completion_tokens?:number;messages:{content:string}[]}[]=[];
 const provider=new GatewayProvider({OPENAI_API_KEY:'test',OPENAI_BASE_URL:'http://a.test/v1',
   OPENAI_GATEWAY_FALLBACK_BASE_URLS:'http://b.test/v1',...(disable?{OPENAI_FALLBACK_MODEL:''}:{})},
   async(url,options)=>{
    const body=JSON.parse(String(options!.body));sent.push(body);
    const code=status(body.model,new URL(String(url)).host);
    if(code!==200)return new Response('',{status:code});
    return Response.json({model:'fixture-model',choices:[{finish_reason:'stop',message:{content:'{}'}}]});
   },async()=>{});
 return {sent,provider};
}

describe('per-workflow gateway routes',()=>{
 it('uses Luna for extraction and keeps a quality-only retry possible',async()=>{
  const {provider,sent}=gateways(()=>200);
  expect(await provider.complete(request('mayor'))).toMatchObject({requestedModel:'sky-fast',servedAlias:'sky-fast'});
  expect(sent[0]).not.toHaveProperty('max_completion_tokens');
  expect(sent[0]).not.toHaveProperty('max_tokens');
  expect(sent[0].messages[1].content).toContain('每部');
  expect(await provider.complete({...request('mayor'),qualityOnly:true})).toMatchObject({requestedModel:'sky-quality',servedAlias:'sky-quality'});
  expect(sent[1].max_completion_tokens).toBe(16000);
 });
 it('keeps a rate-limited extraction on the subscription',async()=>{
  const {provider}=gateways(alias=>alias==='sky-fast'?429:200);
  expect(await provider.complete(request('mayor'))).toMatchObject({requestedModel:'sky-fast',servedAlias:'sky-quality'});
 });
 it('uses the API only after both full capacity passes for hourly',async()=>{
  const {provider,sent}=gateways((a,h)=>a==='sky-fast'?200:h==='a.test'?502:503);
  expect(await provider.complete(request('hourly'))).toMatchObject({requestedModel:'sky-quality',servedAlias:'sky-fast'});
  expect(sent.map(s=>s.model)).toEqual([...Array(6).fill('sky-quality'),...Array(6).fill('sky-quality-fallback'),'sky-fast']);
  expect(sent.at(-1)).not.toHaveProperty('max_completion_tokens');
 });
 it.each(['event','period','channel','daily'])('does not change the %s route',async kind=>{
  const {provider,sent}=gateways(()=>503);
  await expect(provider.complete(request(kind))).rejects.toThrow('503');
  expect(sent.map(s=>s.model)).not.toContain('sky-fast');
 });
 it.each([429,504,401])('does not escalate mixed failures (%i) to a paid hourly request',async code=>{
  const {provider,sent}=gateways((a,h)=>a==='sky-quality-fallback'&&h==='a.test'?code:502);
  await expect(provider.complete(request('hourly'))).rejects.toThrow();
  expect(sent.map(s=>s.model)).not.toContain('sky-fast');
 });
 it('respects the fallback switch and ambiguous outcomes',async()=>{
  const disabled=gateways(()=>502,true);
  await expect(disabled.provider.complete(request('hourly'))).rejects.toThrow('502');
  expect(disabled.sent.every(b=>b.model==='sky-quality')).toBe(true);
  const unknown=gateways(()=>{throw Error('reset');});
  await expect(unknown.provider.complete(request('mayor'))).rejects.toThrow('unknown');
  expect(unknown.sent).toHaveLength(1);
 });
 it('only sends the dated topic and supporting descriptions to period matching',()=>{
  const day={date:'2026-10-10',channels:['unused'],result:'duplicate',userToken:'private',
    topics:[{title:'標題',media:[{channel:'甲',event:{事件:'開幕',描述:'開幕日期',videoId:['unused']}}]}]} as unknown as DailySource;
  expect(periodTopics(day)).toEqual({date:day.date,topics:[{title:'標題',media:[{channel:'甲',event:'開幕',description:'開幕日期'}]}]});
 });
});
