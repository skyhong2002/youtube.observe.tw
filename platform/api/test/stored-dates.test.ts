import {describe,expect,it} from 'vitest';
import {MySqlDialect} from 'drizzle-orm/mysql-core';
import {sql} from 'drizzle-orm';
import {DataSourceUnavailable} from '../src/db/client.js';
import {charted,storedCategoryDates,storedDates} from '../src/reports/stored-dates.js';
const dialect=new MySqlDialect();
const reader=(respond:(text:string,options:unknown)=>unknown[])=>({rows:async(q:never,options:unknown)=>respond(dialect.sqlToQuery(q).sql,options),close:async()=>{}}) as never;
describe('stored dates of an empty report',()=>{
 it('reads both ends in one statement, in date order and under a short deadline',async()=>{
  const seen:[string,unknown][]=[];
  const result=await storedCategoryDates(reader((text,options)=>{seen.push([text,options]);return [{first_date:'2026-01-05',last_date:'2026-10-02T00:00:00.000Z'}];}),{tagid:'7,3'},sql`total_views IS NOT NULL`);
  expect(result).toEqual({from:'2026-01-05',to:'2026-10-02'});expect(seen).toHaveLength(1);
  for(const [text,options] of seen){expect(text).toMatch(/^SELECT \(SELECT the_date FROM .* AND tagid=\? AND total_views IS NOT NULL ORDER BY the_date ASC LIMIT 1\) AS first_date,\(SELECT the_date FROM .* AND tagid=\? AND total_views IS NOT NULL ORDER BY the_date DESC LIMIT 1\) AS last_date$/);expect(options).toEqual({statementMs:1500});}
 });
 it('tells nothing stored from a read that did not finish',async()=>{
  expect(await storedDates(reader(()=>[]),sql`the_date`,sql`t`)).toEqual({from:null,to:null});
  expect(await storedDates(reader(()=>{throw new DataSourceUnavailable('ER_STATEMENT_TIMEOUT','statement-deadline');}),sql`the_date`,sql`t`)).toBeUndefined();
  await expect(storedDates(reader(()=>{throw new TypeError('bug');}),sql`the_date`,sql`t`)).rejects.toThrow('bug');
 });
 it('counts a real zero as a value',()=>{expect(charted([{points:[{value:null}]}])).toBe(false);expect(charted([{points:[{value:null},{value:0}]}])).toBe(true);});
});
