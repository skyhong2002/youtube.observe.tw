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

it('keeps fresh rows and exact values as late entries displace the cutoff',()=>{
 const values=Object.fromEntries(Array.from({length:72},(_,i)=>['t'+i,i-71.25]));
 const byDate=new Map([['a',{tags_result:{...values,zero:-0}}]]);
 const {rows}=dayRanking(['a','a'],byDate,'tags_result',false,new Set(),false);
 expect(new Set(rows).size).toBe(62);
 expect(rows.slice(31)).toStrictEqual(rows.slice(0,31));
 expect(rows[0]).toStrictEqual({date:'a',rank:1,term:'zero',dailyValue:-0,periodTotal:0,total:0,value:-0});
 expect(rows[30]).toStrictEqual({date:'a',rank:31,term:'t42',dailyValue:-29.25,periodTotal:-29.25,total:-29.25,value:-29.25});
});

it('selects by difference and preserves insertion order within a tied group across the boundary',()=>{
 const first='é',second='e\u0301',third='e\u0341';
 const low=Object.fromEntries(Array.from({length:40},(_,i)=>['low'+i,10]));
 const leaders=Object.fromEntries(Array.from({length:29},(_,i)=>['lead'+i,5]));
 const a={...low,[first]:1,[second]:1,[third]:1,...leaders};
 const byDate=new Map([['a',{tags_result:a}],['b',{tags_result:low}]]);
 const {rows}=dayRanking(['a','b'],byDate,'tags_result',true,new Set(),false);
 expect(rows.slice(29,31).map(r=>[r.rank,r.term,r.value])).toEqual([[30,first,0.5],[31,second,0.5]]);
 expect(rows[31].date).toBe('b');
});

it('encodes only terms that reach the matrix',()=>{
 const leaders=Object.fromEntries(Array.from({length:31},(_,i)=>['ok'+i,1]));
 const rank=(bad:number)=>dayRanking(['a'],new Map([['a',{tags_result:{...leaders,'\ud800':bad}}]]),'tags_result',false,new Set(),false);
 expect(rank(0).matrix).toHaveLength(31);
 expect(()=>rank(2)).toThrow(URIError);
});

it('matches a stable full sort when insertions repeat and then move across the list',()=>{
 const values=Object.fromEntries(Array.from({length:160},(_,i)=>[
  'term'+i,i<15?200+i:i<95?i:(i*37)%241-20
 ]));
 const expected=Object.entries(values).sort(([a,x],[b,y])=>y-x||a.localeCompare(b)).slice(0,31);
 const {rows}=dayRanking(['a'],new Map([['a',{tags_result:values}]]),'tags_result',false,new Set(),false);
 expect(rows.map(r=>[r.term,r.value])).toEqual(expected);
});
