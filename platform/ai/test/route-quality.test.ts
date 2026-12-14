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
 it('pins channel requests to sky-fast even when all gateways are busy',async()=>{
  const {sent,provider}=gateways(()=>503);
  await expect(provider.complete(request('channel'))).rejects.toThrow('503');
  expect(sent.map(s=>s.model)).toEqual(Array(6).fill('sky-fast'));
  const ok=gateways(()=>200,true);
  expect(await ok.provider.complete(request('channel'))).toMatchObject({requestedModel:'sky-fast',servedAlias:'sky-fast'});
  expect(ok.sent[0]).not.toHaveProperty('max_completion_tokens');
 });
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
 it.each(['event','period','daily'])('keeps %s on the subscription while it answers',async kind=>{
  const {provider,sent}=gateways(()=>200);
  expect(await provider.complete(request(kind))).toMatchObject({requestedModel:'sky-quality',servedAlias:'sky-quality'});
  expect(sent.map(s=>s.model)).toEqual(['sky-quality']);
 });
 it.each(['event','period','daily'])('ends %s on the API route after both capacity passes',async kind=>{
  const {provider,sent}=gateways(a=>a==='sky-fast'?200:503);
  expect(await provider.complete(request(kind))).toMatchObject({requestedModel:'sky-quality',servedAlias:'sky-fast'});
  expect(sent.map(s=>s.model)).toEqual([...Array(6).fill('sky-quality'),...Array(6).fill('sky-quality-fallback'),'sky-fast']);
  expect(sent.at(-1)).not.toHaveProperty('max_completion_tokens');
  expect(sent.at(-1)!.messages[1].content).toBe('fixture');
 });
 it('switches aliases when the reachable gateway is overloaded and the others cannot be reached',async()=>{
  const sent:string[]=[];
  const unreachable=()=>{throw Object.assign(new TypeError('fetch failed'),{cause:{code:'UND_ERR_CONNECT_TIMEOUT'}});};
  const provider=new GatewayProvider({OPENAI_API_KEY:'test',OPENAI_BASE_URL:'http://a.test/v1',OPENAI_GATEWAY_FALLBACK_BASE_URLS:'http://b.test/v1,http://c.test/v1'},
   async(url,options)=>{const model=JSON.parse(String(options!.body)).model;const host=new URL(String(url)).host;sent.push(`${model}@${host}`);
    if(host!=='a.test')return unreachable();
    return model==='sky-fast'?Response.json({model:'gpt-6-luna',choices:[{finish_reason:'stop',message:{content:'{}'}}]}):new Response('',{status:503});},async()=>{});
  expect(await provider.complete(request('daily'))).toMatchObject({requestedModel:'sky-quality',servedAlias:'sky-fast'});
  expect(sent.filter(s=>s.endsWith('@a.test'))).toEqual([...Array(3).fill('sky-quality@a.test'),...Array(3).fill('sky-quality-fallback@a.test'),'sky-fast@a.test']);
 });
 it('does not switch aliases when no gateway can be reached',async()=>{
  const sent:string[]=[];
  const provider=new GatewayProvider({OPENAI_API_KEY:'test',OPENAI_BASE_URL:'http://a.test/v1',OPENAI_GATEWAY_FALLBACK_BASE_URLS:'http://b.test/v1'},
   async(_url,options)=>{sent.push(JSON.parse(String(options!.body)).model);throw Object.assign(new TypeError('fetch failed'),{cause:{code:'ECONNREFUSED'}});},async()=>{});
  await expect(provider.complete(request('daily'))).rejects.toThrow('unreachable');
  expect(sent).toEqual(['sky-quality','sky-quality']);
 });
 it('treats an unfinished 200 answer like capacity and moves on',async()=>{
  const sent:string[]=[];
  const provider=new GatewayProvider({OPENAI_API_KEY:'test',OPENAI_BASE_URL:'http://a.test/v1',OPENAI_GATEWAY_FALLBACK_BASE_URLS:'http://b.test/v1'},
   async(_url,options)=>{const body=JSON.parse(String(options!.body));sent.push(body.model);
    if(body.model==='sky-quality')return Response.json({model:'m',choices:[{finish_reason:'length',message:{content:'{"'}}]});
    if(body.model==='sky-quality-fallback')return new Response('not json',{status:200});
    return Response.json({model:'gpt-6-luna',choices:[{finish_reason:'stop',message:{content:'{}'}}]});},async()=>{});
  expect(await provider.complete(request('daily'))).toMatchObject({servedAlias:'sky-fast',model:'gpt-6-luna'});
  expect(sent).toEqual(['sky-quality','sky-quality','sky-quality-fallback','sky-quality-fallback','sky-fast']);
 });
 it('does not route a refused answer elsewhere',async()=>{
  const sent:string[]=[];
  const provider=new GatewayProvider({OPENAI_API_KEY:'test',OPENAI_BASE_URL:'http://a.test/v1',OPENAI_GATEWAY_FALLBACK_BASE_URLS:'http://b.test/v1'},
   async(_url,options)=>{sent.push(JSON.parse(String(options!.body)).model);return Response.json({model:'m',choices:[{finish_reason:'stop',message:{content:'',refusal:'no'}}]});},async()=>{});
  await expect(provider.complete(request('daily'))).rejects.toThrow('refused');
  expect(sent).toEqual(['sky-quality']);
 });
 it('lets a quality-only mayor retry recover from an unfinished answer without returning to Luna',async()=>{
  const sent:string[]=[];
  const provider=new GatewayProvider({OPENAI_API_KEY:'test',OPENAI_BASE_URL:'http://a.test/v1',OPENAI_GATEWAY_FALLBACK_BASE_URLS:'http://b.test/v1'},
   async(_url,options)=>{const model=JSON.parse(String(options!.body)).model;sent.push(model);
    return model==='sky-quality'?Response.json({model:'m',choices:[{finish_reason:'length',message:{content:''}}]}):Response.json({model:'gpt-6.1-sol',choices:[{finish_reason:'stop',message:{content:'{}'}}]});},async()=>{});
  expect(await provider.complete({...request('mayor'),qualityOnly:true})).toMatchObject({requestedModel:'sky-quality',servedAlias:'sky-quality-fallback'});
  expect(sent).not.toContain('sky-fast');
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
