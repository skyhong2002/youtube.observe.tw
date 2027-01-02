import {deferred} from './deferred.js';
import {createHash} from 'node:crypto';
import {describe, expect, it, vi} from 'vitest';
import {MySqlDialect} from 'drizzle-orm/mysql-core';
import type {SQL} from 'drizzle-orm';
import type {Reader, Row} from '../src/db/client.js';
import {channelComparison, channelInsights, peopleReport, personReport} from '../src/reports/people.js';
import {BadQuery} from '../src/reports/query.js';
import {personLabel} from '../../shared/people.js';
import {eventPerspective} from '../../shared/ai-perspective.js';

const query = {date:'2026-12-13',days:'3'};
const a = 'AbCdEfg1234', b = 'abcdEfg1234', c = 'CcCdEfg1234';
const title = '人物甲交出亮眼成績';
const rating = {人物:'人物甲',videoId:a,態度:'正面',信心:'中',判斷依據:'標題肯定',原文:title,版本:'title-tone-v1',標題雜湊:createHash('sha256').update(title).digest('base64url')};
const event = {事件:'成果公布',人物:['人物甲','人物甲','人物乙','無','警方'],videoId:[a,a,b,c,'unknown_123','bad'],分類:'政治',角度:'偏臺灣',陣營:'民進黨',人物評價:[rating]};

it('keeps the raw snapshot while separating quoted views, non-party events and missing evidence', async () => {
    const base = {category:'天然災害',title:'甘肅規模5.8地震造成死傷',description:'房屋倒塌並展開搜救',angle:'無法判斷',camp:'無法判斷'};
    expect(eventPerspective(base)).toMatchObject({angle:'事實報導',camp:'不涉及政黨',focus:'地震災情',derived:true});
    for (const title of ['政府救災引發爭議','指示地震救災','地震後遊行','暖化可能帶來地震','資訊不足']) {
        expect(eventPerspective({...base,title})).toMatchObject({angle:'無法判斷',camp:'無法判斷',derived:false});
    }
    expect(eventPerspective({...base,category:'政治',title:'某黨人士表示應停止攻擊'})).toMatchObject({angle:'引述說法',camp:'引述說法'});
    expect(eventPerspective({...base,angle:'引述說法',camp:'泛藍'})).toMatchObject({angle:'引述說法',camp:'引述說法',derived:true});
    expect(eventPerspective({...base,focus:'目前只有初報'})).toMatchObject({derived:false});
    const {reader}=fixture([source(1,[
        {事件:base.title,描述:base.description,分類:base.category,角度:base.angle,陣營:base.camp,videoId:[a]},
        {事件:'驗票',描述:'公布結果',分類:'選舉',角度:'事實報導',陣營:'泛綠',陣營依據:'',報導焦點:'票數差距',videoId:[b]}
    ])]);
    const result=await channelInsights(reader,1,{...query,camp:'不涉及政黨',angle:'事實報導'});
    expect(result.timeline).toMatchObject([{title:base.title,angle:base.angle,camp:base.camp}]);
    expect(result.camps.map(c=>c.label).sort()).toEqual(['不涉及政黨','無法判斷'].sort());
    expect((await channelComparison(reader,query)).channels[0].camps).toEqual(result.camps);
    expect((await channelInsights(reader,1,{...query,camp:'無法判斷'})).timeline).toMatchObject([{focus:'票數差距',camp:'泛綠',campEvidence:''}]);
});
function source(pk:number, events:unknown, id = 1, date='2026-12-13') {
    return {pk,u_id:id,channelTitle:'測試頻道'+id,ai_type:'model',date_from:date+' 00:00:00',date_to:date+' 23:59:59',data_type:'oneday',user_token:'CLI',ctime:date+' 19:00:00',result_json:JSON.stringify(events)};
}

function fixture(rows:Row[], checks?:Row[], videos?:Row[]) {
    const dialect = new MySqlDialect(), calls:string[]=[];
    const reader: Reader = {
        close:async () => {},
        async rows<T extends Row>(query: SQL) {
            const {sql,params} = dialect.sqlToQuery(query);
            calls.push(sql);
            if (sql.includes('JOIN (SELECT MAX(pk)')) return rows.map(r=>({...r,bytes:Buffer.byteLength(String(r.result_json))})) as unknown as T[];
            if (sql.includes('NOT EXISTS')) {
                const selected=JSON.parse(String(params[0])) as [number][];
                return rows.filter(r=>selected.some(([pk])=>pk===r.pk)) as T[];
            }
            if (sql.includes('published_before')) return (checks ?? rows.map(r => ({pk:r.pk,published:1,pending:0,published_before:1}))) as T[];
            if (sql.includes('JOIN urt_video v')) return (videos ?? [{videoId:a,u_id:1,title},{videoId:b,u_id:1,title:'人物乙出席活動'},{videoId:c,u_id:2,title:'另一頻道'}]) as T[];
            if (sql.includes('FROM urt_channel WHERE')) return [{u_id:1,title:'測試頻道1'}] as unknown as T[];
            throw new Error('Unexpected query');
        }
    };
    return {reader,calls};
}

describe('person and channel reports', () => {
    it('joins evidence to exact channel/video/person, dedupes repeated references across topics and distinguishes missing days from zero',async () => {
        const {reader} = fixture([
            source(5,[event,{...event,事件:'記者會',人物:['人物甲'],videoId:[a]}]),
            source(4,[{事件:'相關發展',人物:['人物甲'],videoId:[c]}],2),
            source(1,[{事件:'其他事件',人物:['人物乙']}],1,'2026-12-11')
        ]);
        const ranking = await peopleReport(reader,{...query,limit:'1'});
        expect(ranking).toMatchObject({total:2,coverage:{channels:2,observedDays:2,unresolvedVideos:3},ranking:[{name:'人物甲',events:3,videos:3,channels:2,tones:{正面:1,負面:0}}]});
        expect(ranking.ranking[0].trend.map(t => t.videos)).toEqual([0,null,3]);
        expect(ranking.ranking[0].trend.map(t => t.tones?.正面 ?? null)).toEqual([0,null,1]);
        expect((await peopleReport(reader,{...query,q:'乙'})).ranking.map(r=>r.name)).toEqual(['人物乙']);
        const result = await personReport(reader,'人物甲',{...query,channelId:'1',tone:'正面',offset:'1'});
        expect(result).toMatchObject({events:3,total:2,timeline:[{title:'記者會',model:'model',evidence:[{videoId:a,name:'人物甲',reason:'標題肯定',excerpt:title}]}]});
        expect(result.timeline[0].href).toBe('/channels/1/ai/days?pk=5&event='+encodeURIComponent('記者會')+'&item=1');
        expect(result.media.map(m=>[m.events,m.videos,m.tones.正面])).toEqual([[2,2,1],[1,1,0]]);
        expect((await personReport(reader,'人物乙',{...query,tone:'正面'})).timeline).toEqual([]);
    });

    it('sorts every matching person before pagination with the original rank breaking ties', async () => {
        const {reader} = fixture([
            source(5,[{事件:'出席',人物:['Alex','Bob'],videoId:[a]},
                {事件:'回應',人物:['Bob'],videoId:[a]},{事件:'訪談',人物:['Bob'],videoId:[a]}]),
            source(4,[{事件:'另一頻道',人物:['Alex'],videoId:[c]}],2),
            source(1,[{事件:'前日報導',人物:['Andy'],videoId:[a,b]}],1,'2026-12-11')
        ]);
        const names = async (params:Record<string,string>) =>
            (await peopleReport(reader,{...query,...params})).ranking.map(row=>row.name);
        expect(await names({})).toEqual(['Bob','Alex','Andy']);
        expect(await names({sort:'name'})).toEqual(['Alex','Andy','Bob']);
        expect(await names({sort:'name',order:'desc'})).toEqual(['Bob','Andy','Alex']);
        expect(await names({sort:'videos'})).toEqual(['Alex','Andy','Bob']);
        expect(await names({sort:'channels'})).toEqual(['Alex','Bob','Andy']);
        expect(await names({sort:'latest',order:'asc'})).toEqual(['Andy','Bob','Alex']);
        expect(await names({sort:'events',order:'asc',limit:'1'})).toEqual(['Andy']);
        expect(await names({q:'a',sort:'videos',limit:'1',offset:'1'})).toEqual(['Andy']);
        expect(await names({sort:'videos',limit:'1',offset:'2'})).toEqual(['Bob']);
    });

    it('sorts analysed titles by distinct verified person-video pairs', async () => {
        const excerpt = '人物乙出席活動';
        const other = {...rating,人物:'人物乙',videoId:b,原文:excerpt,態度:'中立',判斷依據:'事實陳述',
            標題雜湊:createHash('sha256').update(excerpt).digest('base64url')};
        const {reader} = fixture([source(5,[
            {...event,人物:['人物甲'],videoId:[a]},{...event,事件:'再報導',人物:['人物甲'],videoId:[a]},
            {事件:'整理',人物:['人物乙','人物丙'],videoId:[a,b],人物評價:[rating,other]}
        ])]);
        const result = await peopleReport(reader,{...query,sort:'analysed',order:'asc'});
        expect(result.ranking.map(row=>row.name)).toEqual(['人物丙','人物甲','人物乙']);
        expect(result.ranking[1].tones.正面).toBe(1);
        expect(result.ranking[2].tones.中立).toBe(1);
    });

    it('removes tone after a title edit even when the excerpt still matches', async () => {
        const {reader}=fixture([source(1,[event])],undefined,[{videoId:a,u_id:1,title:'對手質疑'+title+'？'}]);
        const result=await personReport(reader,'人物甲',query);
        expect(result.timeline[0].videos).toHaveLength(1);
        expect(result.timeline[0].evidence).toEqual([]);
        expect(result.tones.正面).toBe(0);
    });

    it('withholds changed, malformed, pending, and diverged analyses; never treats unverified legacy tone as evidence',async () => {
        const {reader} = fixture([
            source(1,[event]),source(2,[event],2),source(3,[event],3),source(4,{},4),source(5,[{人物:['未知']}],5)
        ],[
            {pk:1,published:0},{pk:2,pending:1},{pk:3,published_before:1},{pk:4,published:1},{pk:5,published:1}
        ]);
        const result=await personReport(reader,'人物甲',query);
        expect(result.coverage).toMatchObject({sources:1,withheldSources:4});
        expect(result.timeline).toMatchObject([{evidence:[]}]);
        expect(result.tones.無法判斷).toBe(0);
    });

    it('drops unsupported, ambiguous, title-changed and contradictory attributions',async () => {
        const ratings = [
            {...rating,版本:'v2'},{...rating,人物:'不在事件'},{...rating,原文:'人物甲勝出'},
            {...rating,判斷依據:'標題批評'},{...rating,信心:'低'},{...rating,videoId:b}
        ];
        const {reader}=fixture([source(1,[{...event,人物評價:ratings}])]);
        expect((await personReport(reader,'人物甲',query)).timeline[0].evidence).toEqual([]);
        const conflict = fixture([source(1,[event,{...event,人物評價:[{...rating,判斷依據:'標題批評',態度:'負面'}]}])]);
        expect((await personReport(conflict.reader,'人物甲',query)).timeline.every(e=>e.evidence.length===0)).toBe(true);
        const duplicate = fixture([source(1,[event])],undefined,[{videoId:a,u_id:1,title},{videoId:a,u_id:1,title}]);
        expect((await personReport(duplicate.reader,'人物甲',query)).videos).toBe(0);
    });

    it('keeps free-text descriptions distinct from explicit camp labels; timeline filters do not change report totals',async () => {
        const {reader} = fixture([source(1,[event,{...event,事件:'對照',角度:'比較美國與中國',陣營:'民進黨與國民黨交鋒'},{事件:'天氣'}])]);
        const result = await channelInsights(reader,1,{...query,camp:'泛綠',angle:'台灣',category:'政治'});
        expect(result.events).toBe(3);
        expect(result.timeline.map(e=>e.title)).toEqual(['成果公布']);
        expect(result.camps.map(s=>s.label).sort()).toEqual(['泛綠','其他描述','無法判斷'].sort());
        expect(result.angles.map(s=>s.label).sort()).toEqual(['台灣','其他描述','無法判斷'].sort());
        expect((await channelComparison(reader,query)).channels[0].camps).toEqual(result.camps);
    });

    it('shares concurrent loads by Reader and period only and reads the next revision on a subsequent request',async () => {
        const {reader,calls} = fixture([source(1,[event])]);
        await Promise.all([peopleReport(reader,query),personReport(reader,'人物甲',query),channelComparison(reader,query)]);
        expect(calls).toHaveLength(4);
        await peopleReport(reader,query);
        expect(calls).toHaveLength(8);
    });

    it('stops before another SQL query after a slow source read',async () => {
        const {reader,calls} = fixture([source(1,[event])]);
        const now = vi.spyOn(performance,'now').mockImplementation(() => calls.length ? 10_002 : 1);
        try {
            await expect(peopleReport(reader,query)).rejects.toMatchObject({category:'statement-deadline'});
            expect(calls).toHaveLength(1);
        } finally {now.mockRestore();}
    });

    it('bounds concurrent input and releases capacity after the original load fails',async () => {
        let unblock!: () => void;
        const release = new Promise<void>(resolve => {unblock=resolve;});
        let started!: () => void;
        const reading = new Promise<void>(resolve => {started=resolve;});
        const dialect = new MySqlDialect();
        let fail = true;
        const reader:Reader = {
            close: async () => {},
            async rows<T extends Row>(query: SQL) {
                if (dialect.sqlToQuery(query).sql.includes('JOIN (SELECT MAX(pk)')) {
                    return Array.from({length:600},(_,i)=>({pk:i,u_id:1,date_from:'2026-11-01',bytes:60_000})) as unknown as T[];
                }
                if (fail) {
                    started();
                    await release;
                    throw new Error('read failed');
                }
                return [];
            }
        };
        const original = peopleReport(reader,query);
        await reading;
        await expect(peopleReport(reader,{...query,days:'28'})).rejects.toMatchObject({category:'pool-admission'});
        fail=false;
        unblock();
        await expect(original).rejects.toThrow('read failed');
        expect((await peopleReport(reader,query)).coverage.withheldSources).toBe(600);
    });

    it('rejects unsafe paths, unbounded windows, oversized responses or invalid selections',async () => {
        const {reader,calls} = fixture([]);
        for (const name of ['..','a/b','a\\b','\n','?','.', '警方','\ud800']) expect(personLabel(name)).toBe(false);
        for (const params of [{days:'91'},{limit:'51'},{q:'a'.repeat(101)},{date:'2026-12-32'},
            {sort:'unknown'},{sort:['events']},{order:'up'},{order:['asc']}]) {
            await expect(peopleReport(reader,params)).rejects.toBeInstanceOf(BadQuery);
        }
        await expect(personReport(reader,'人物甲',{tone:'支持'})).rejects.toBeInstanceOf(BadQuery);
        await expect(personReport(reader,'人物甲',{channelId:'0'})).rejects.toBeInstanceOf(BadQuery);
        expect(calls).toHaveLength(0);
        const huge = fixture(Array.from({length:3601},(_,i)=>source(i+1,[event])));
        await expect(peopleReport(huge.reader,query)).rejects.toMatchObject({statusCode:422});
        expect(huge.calls).toHaveLength(1);
    });
});

it('queues distinct windows before SQL, coalesces waiters and releases all slots',async()=>{
    const gate=deferred<void>();
    let calls=0,active=0,peak=0;
    const reader:Reader={close:async()=>{},async rows(){
        calls++;active++;peak=Math.max(peak,active);
        await gate.promise;
        active--;return [];
    }};
    const run=(days:number)=>peopleReport(reader,{...query,days:String(days)});
    const all=Promise.all([...Array.from({length:12},(_,i)=>run(i+1)),run(12)]);
    try{
        await expect(run(13)).rejects.toMatchObject({category:'pool-admission'});
        expect(calls).toBe(4);
    }finally{gate.resolve();}
    await all;
    expect(calls).toBe(12);expect(peak).toBe(4);
    await run(13);expect(calls).toBe(13);
});

it('allows a large overlapping people window to use memory released during its short wait',async()=>{
    const gate=deferred<void>(),reading=deferred<void>(),second=deferred<void>();
    const dialect=new MySqlDialect();
    let loads=0;
    const reader:Reader={close:async()=>{},async rows<T extends Row>(q:SQL){
        if(dialect.sqlToQuery(q).sql.includes('JOIN (SELECT MAX(pk)')){
            if(++loads===2)second.resolve();
            return Array.from({length:600},(_,i)=>({pk:i,u_id:1,date_from:'2026-11-01',bytes:60000})) as unknown as T[];
        }
        reading.resolve();await gate.promise;return [];
    }};
    const one=peopleReport(reader,query);await reading.promise;
    const two=peopleReport(reader,{...query,days:'28'});await second.promise;
    await new Promise(r=>setTimeout(r,5));gate.resolve();
    for(const result of await Promise.all([one,two]))expect(result.coverage.withheldSources).toBe(600);
});

import {enablePeopleCache} from '../src/reports/people-sources.js';
it('preloads the dedicated worker in sequence, reuses its windows and stops the timer',async()=>{
    vi.useFakeTimers();
    const {reader,calls}=fixture([]);
    const stop=enablePeopleCache(reader,true);
    try{
        await vi.advanceTimersByTimeAsync(1);
        const reads=()=>calls.filter(s=>s.includes('JOIN (SELECT MAX(pk)')).length;
        expect(reads()).toBe(3);
        for(const days of ['7','30','90'])await peopleReport(reader,{days});
        expect(reads()).toBe(3);
        await vi.advanceTimersByTimeAsync(45000);
        expect(reads()).toBe(9);
        stop();
        await vi.advanceTimersByTimeAsync(120000);
        expect(reads()).toBe(9);
    }finally{stop();vi.useRealTimers();}
});
it('reuses overlapping channel/day sources after checking current revisions and rechecks replacement rows',async()=>{
    const rows=[source(1,[event])],{reader,calls}=fixture(rows);
    const stop=enablePeopleCache(reader);
    try{
        const first=await peopleReport(reader,query);
        const next=await peopleReport(reader,{...query,days:'4'});
        expect(next.ranking.map(r=>r.name)).toEqual(first.ranking.map(r=>r.name));
        expect(calls.filter(s=>s.includes('JOIN (SELECT MAX(pk)'))).toHaveLength(2);
        expect(calls.filter(s=>s.includes('NOT EXISTS'))).toHaveLength(1);
        rows[0]=source(2,[{...event,人物:['全新人名']}]);
        const changed=await peopleReport(reader,{...query,days:'5'});
        expect(changed.ranking.map(r=>r.name)).toEqual(['全新人名']);
        expect(calls.filter(s=>s.includes('NOT EXISTS'))).toHaveLength(2);
    }finally{stop();}
});

it('publishes verified slices once across simultaneous overlapping windows and keeps name filters independent',async()=>{
    const {reader,calls}=fixture([source(1,[event])]);
    const stop=enablePeopleCache(reader);
    try{
        const [first,second,detail]=await Promise.all([
            peopleReport(reader,{...query,q:'甲'}),
            peopleReport(reader,{...query,days:'4',q:'乙'}),
            personReport(reader,'人物乙',query)
        ]);
        expect(first.ranking.map(r=>r.name)).toEqual(['人物甲']);
        expect(second.ranking.map(r=>r.name)).toEqual(['人物乙']);
        expect(detail.events).toBe(1);
        expect(calls.filter(s=>s.includes('JOIN (SELECT MAX(pk)'))).toHaveLength(2);
        expect(calls.filter(s=>s.includes('NOT EXISTS'))).toHaveLength(1);
    }finally{stop();}
});

it('lets short reports use the connection between batches of a long cold history',async()=>{
 const gate=deferred<void>(),started=deferred<void>();
 let calls=0;
 const reader:Reader={close:async()=>{},async rows(){
   if(++calls===1){started.resolve();await gate.promise;}
   return [];
 }};
 const stop=enablePeopleCache(reader);
 const history=peopleReport(reader,{...query,days:'90'});
 try{
   await started.promise;
   const short=await peopleReport(reader,{...query,days:'7'});
   expect(short.total).toBe(0);expect(calls).toBe(2);
 }finally{gate.resolve();await history;stop();}
});
