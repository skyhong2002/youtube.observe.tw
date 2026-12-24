import {describe,expect,it} from 'vitest';
import {MySqlDialect} from 'drizzle-orm/mysql-core';
import {sql} from 'drizzle-orm';
import {DataSourceUnavailable} from '../src/db/client.js';
import {charted,storedCategoryDates,storedDates} from '../src/reports/stored-dates.js';
const dialect=new MySqlDialect();
const reader=(respond:(text:string,options:unknown)=>unknown[])=>({rows:async(q:never,options:unknown)=>respond(dialect.sqlToQuery(q).sql,options),close:async()=>{}}) as never;
describe('stored dates of an empty report',()=>{
 it('reads each end once, in date order and under a short deadline',async()=>{
  const seen:[string,unknown][]=[];
  const result=await storedCategoryDates(reader((text,options)=>{seen.push([text,options]);return [{stored_date:text.includes('DESC')?new Date('2026-10-02T00:00:00Z').toISOString():'2026-01-05'}];}),{tagid:'7,3'},sql`total_views IS NOT NULL`);
  expect(result).toEqual({from:'2026-01-05',to:'2026-10-02'});expect(seen).toHaveLength(2);
  for(const [text,options] of seen){expect(text).toMatch(/AND tagid=\? AND total_views IS NOT NULL ORDER BY the_date (ASC|DESC) LIMIT 1$/);expect(options).toEqual({statementMs:1500});}
 });
 it('tells nothing stored from a read that did not finish',async()=>{
  expect(await storedDates(reader(()=>[]),sql`the_date`,sql`t`)).toEqual({from:null,to:null});
  expect(await storedDates(reader(()=>{throw new DataSourceUnavailable('ER_STATEMENT_TIMEOUT','statement-deadline');}),sql`the_date`,sql`t`)).toBeUndefined();
  await expect(storedDates(reader(()=>{throw new TypeError('bug');}),sql`the_date`,sql`t`)).rejects.toThrow('bug');
 });
 it('counts a real zero as a value',()=>{expect(charted([{points:[{value:null}]}])).toBe(false);expect(charted([{points:[{value:null},{value:0}]}])).toBe(true);});
});
