import {deferred} from './deferred.js';
import {it,expect,vi} from 'vitest';
import {sql} from 'drizzle-orm';
import {MySqlDialect} from 'drizzle-orm/mysql-core';
import {keywordCoverage} from '../src/reports/keyword-coverage.js';
import {DataSourceUnavailable,DataQueryFailed,type Reader,type Row} from '../src/db/client.js';
import {reports} from '../src/reports/service.js';

const stats={sourceVideos:12,freshVideos:10,staleVideos:1,unprocessedVideos:1};
const readerWith=(load:()=>Promise<Row[]>):Reader=>({close:async()=>{},rows:load as Reader['rows']});
it('coalesces across terms, offsets and sort orders but isolates source scopes, rules and versions',async()=>{
    const dialect=new MySqlDialect();
    let runs=0,version='v1',rule='exact-text-v1',today=new Date('2026-10-10T04:00:00Z');
    const reader:Reader={close:async()=>{},async rows<T extends Row>(q:Parameters<Reader['rows']>[0]){
        const s=dialect.sqlToQuery(q).sql;
        let rows:Row[]=[];
        if(s.includes('SELECT c.run_id'))rows=[{run_id:version,matching_rule:rule}];
        if(s.includes('AS sourceVideos')){runs++;rows=[stats];}
        if(s.includes('COUNT(*) AS total'))rows=[{total:0}];
        return rows as T[];
    }};
    const service=reports(reader,()=>today);
    const read=(keyword:string,extra:Record<string,string|undefined>={})=>service.videos({keyword,days:'7',...extra});
    const results=await Promise.all([read('甲'),read('乙',{offset:'100'}),read('丙',{column:'viewCount'})]);
    for(const result of results)expect(result.evidenceCoverage).toMatchObject({...stats,coverageStatus:'available',keywordMatchedVideos:0});
    expect(runs).toBe(1);
    for(const filter of [{tagid:'1'},{tagid:'2'},{channelId:'1'},{q:'甲'},{or:'1'},{min:'0'},{days:'2'}] as const)await read('丁',filter);
    expect(runs).toBe(8);
    version='v2';await read('戊');rule='youtube-quality-v2';await read('己');
    today=new Date(+today+86400000);await read('庚');
    expect(runs).toBe(11);
});

it('keeps one long scan isolated and retains completed counts for retry after the page stops waiting',async()=>{
    const gate=deferred<Row[]>(),load=vi.fn(()=>gate.promise);
    const normal=vi.fn(async()=>[stats]);
    const coverage=keywordCoverage(readerWith(normal),readerWith(load),20);
    const query=sql`SELECT ${1}`,other=sql`SELECT ${2}`;
    const first=coverage(query,true),second=coverage(query,true);
    expect(await coverage(other,true)).toBeNull();
    expect(await coverage(other,false)).toEqual([stats]);
    expect(await Promise.all([first,second])).toEqual([null,null]);
    gate.resolve([stats]);
    expect(await coverage(query,true)).toEqual([stats]);
    expect(await coverage(query,true)).toEqual([stats]);
    expect(load).toHaveBeenCalledTimes(1);expect(normal).toHaveBeenCalledTimes(1);
});

it('isolates cursor ceilings and SQL shapes, expires successes and propagates query defects',async()=>{
    let calls=0;
    const read=keywordCoverage(readerWith(async()=>{
        calls++;
        if(calls===1)throw new DataSourceUnavailable();
        if(calls===2)throw new DataQueryFailed('ER_BAD_FIELD_ERROR');
        return [stats];
    }));
    const base=sql`SELECT pk WHERE pk<=${'1'}`;
    expect(await read(base,false)).toBeNull();
    await expect(read(base,false)).rejects.toBeInstanceOf(DataQueryFailed);
    vi.useFakeTimers();
    try{
        const rows=await read(base,false);rows![0]!.freshVideos=0;
        expect(await read(base,false)).toEqual([stats]);expect(calls).toBe(3);
        await read(sql`SELECT pk WHERE pk<=${'2'}`,false);
        await read(sql`SELECT pk WHERE u_id<=${'1'}`,false);
        expect(calls).toBe(5);
        await vi.advanceTimersByTimeAsync(15001);
        await read(base,false);expect(calls).toBe(6);
    }finally{vi.useRealTimers();}
});

it('uses the isolated reader only for long, unrestricted date ranges, retrying missing aggregates',async()=>{
    const dialect=new MySqlDialect();
    let short=0;
    const normal:Reader={close:async()=>{},async rows<T extends Row>(q:Parameters<Reader['rows']>[0]){
        const s=dialect.sqlToQuery(q).sql;
        let rows:Row[]=[];
        if(s.includes('SELECT c.run_id'))rows=[{run_id:'v1',matching_rule:'exact-text-v1'}];
        if(s.includes('AS sourceVideos')){short++;rows=[stats];}
        if(s.includes('COUNT(*) AS total'))rows=[{total:0}];
        return rows as T[];
    }};
    const long=vi.fn(async()=>[stats]).mockResolvedValueOnce([]);
    const service=reports(normal,()=>new Date('2026-10-10T04:00:00Z'),undefined,undefined,undefined,undefined,readerWith(long));
    const read=(filters:Record<string,string>)=>service.videos({keyword:'甲',...filters});
    expect((await read({days:'30'})).evidenceCoverage?.coverageStatus).toBe('unavailable');
    expect((await read({days:'30'})).evidenceCoverage?.coverageStatus).toBe('available');
    await read({days:'21'});await read({days:'90',channelId:'1'});await read({hours:'600'});
    await read({from:'2026-09-01',to:'2026-10-01'});
    expect(short).toBe(2);expect(long).toHaveBeenCalledTimes(4);
});

it('serializes long totals behind coverage and coalesces only identical term counts',async()=>{
    const gate=deferred<Row[]>(),total={total:5};
    const scan=vi.fn(async()=>[total] as Row[]).mockImplementationOnce(()=>gate.promise);
    const read=keywordCoverage(readerWith(async()=>[]),readerWith(scan),20);
    const first=read(sql`SELECT 'coverage'`,true);
    const term=(name:string)=>read(sql`SELECT COUNT(*) WHERE name=${name}`,true,'keyword-video-count');
    expect(await Promise.all([first,term('a'),term('a'),term('b')])).toEqual([null,null,null,null]);
    expect(scan).toHaveBeenCalledTimes(1);
    gate.resolve([stats]);
    expect(await term('a')).toEqual([total]);
    expect(await term('a')).toEqual([total]);
    expect(await term('b')).toEqual([total]);
    expect(scan).toHaveBeenCalledTimes(3);
});

it('keeps both long results through a second 30s scan and a retry, then expires them',async()=>{
    vi.useFakeTimers();
    try{
        const load=vi.fn(async()=>[stats]);
        const read=keywordCoverage(readerWith(load),readerWith(load));
        const counts=()=>read(sql`SELECT COUNT(*) AS total`,true,'keyword-video-count');
        const sources=()=>read(sql`SELECT 'coverage'`,true);
        await sources();
        await vi.advanceTimersByTimeAsync(30000);
        await counts();
        await vi.advanceTimersByTimeAsync(15001);
        await Promise.all([sources(),counts()]);
        expect(load).toHaveBeenCalledTimes(2);
        await vi.advanceTimersByTimeAsync(15000);
        await Promise.all([sources(),counts()]);
        expect(load).toHaveBeenCalledTimes(3);
        await vi.advanceTimersByTimeAsync(30000);
        await counts();
        expect(load).toHaveBeenCalledTimes(4);
    }finally{vi.useRealTimers();}
});
