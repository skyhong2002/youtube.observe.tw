import {expect,it} from 'vitest';
import {ReportReadBound} from '../src/reports/cache-weights.js';
import {dayRanking} from '../src/reports/day-ranking.js';
import {stopwordSet} from '../src/reports/stopwords.js';

it('filters decoded terms before summing and leaves the cache reusable',()=>{
 const max=Number.MAX_SAFE_INTEGER,stop=stopwordSet(['line','本機']);
 const raw={tags_result:[{tag:' LINE ',count:max},{tag:'本機',count:max},{tag:'2026年',count:1},
  {tag:' 228 ',count:8},{tag:'228',weight:9,count:'-0.25'},{tag:'零',count:0}]};
 const byDate=new Map([['b',{tags_video:raw}],['a',{tags_video:raw}]]);
 const result=dayRanking(['a','缺','b'],byDate,'tags_video',true,stop,false);
 expect(result.rows.map(r=>r.term)).toEqual(['零','228','零','228']);
 expect(result.rows[1]).toStrictEqual({date:'a',rank:2,term:'228',dailyValue:-0.25,periodTotal:-0.5,total:-0.5,value:-0.25+0.5/3});
 expect(result.matrix[1]?.['缺']).toBeNull();
 expect(()=>dayRanking(['a','b'],byDate,'tags_video',false,new Set(),false)).toThrow(ReportReadBound);
});

it('keeps the final filter result for a repeated date, counting it once in totals',()=>{
 const calls:string[]=[],stop={has(term:string){calls.push(term);return calls.length===1;}};
 const byDate=new Map([['a',{tags_result:{a:3}}],['b',{tags_result:{b:1}}]]);
 const result=dayRanking(['a','b','a'],byDate,'tags_result',true,stop,false);
 expect(calls).toEqual(['a','b','a']);
 expect(result.rows.map(r=>[r.date,r.periodTotal,r.value])).toEqual([['a',3,2],['b',1,1-1/3],['a',3,2]]);
});

it('keeps stable locale ties at the cutoff and checks totals even below it',()=>{
 const first='e\u0301',second='é',leaders=Object.fromEntries(Array.from({length:30},(_,i)=>['詞'+i,2]));
 const values={...leaders,[first]:1,[second]:1,low:-Number.MAX_SAFE_INTEGER};
 const byDate=new Map([['a',{tags_result:values}],['b',{tags_result:{...values,low:-1}}]]);
 const {rows}=dayRanking(['a'],byDate,'tags_result',false,new Set(),false);
 expect(rows).toHaveLength(31);
 expect(rows[30]).toMatchObject({rank:31,term:first});
 expect(()=>dayRanking(['a','b'],byDate,'tags_result',false,new Set(),false)).toThrow('Daily cache aggregate exceeds numeric precision');
});

it('distinguishes empty after exclusions from malformed data for the fallback gate',()=>{
 const input=new Map([['a',{tags_result:'{"排除":1}'}],['b',{tags_result:'{'}]]),stop=new Set(['排除']);
 expect(dayRanking(['a'],input,'tags_result',true,stop,true)).toMatchObject({rows:[],matrix:[],comparable:true,diff:true,malformedDates:[]});
 const result=dayRanking(['b','a','缺'],input,'tags_result',true,stop,true,new Set(['缺']));
 expect(result).toMatchObject({rows:[],comparable:false,diff:false,malformedDates:['b']});
 expect(result.metrics.map(r=>r.status)).toEqual(['malformed-terms','available','withheld']);
});
