import {expect, it} from 'vitest';
import {MySqlDialect} from 'drizzle-orm/mysql-core';
import {buildApp} from '../src/app.js';
import {rolling} from '../src/reports/rolling.js';
import {TrendStore,validWindow,shiftDay} from '../src/trend-store.js';
import {trendWindows} from '../../shared/trend-settings.js';

const end='2027-01-01';
const clock=()=>new Date(end+'T06:00:00Z');
const range='from='+end+'&to='+end;
const dialect=new MySqlDialect();

it('includes the endpoint once, counts actual zeroes and skips missing dates',()=>{
    const values=new Map([[end,0],['2026-12-30',7],['2026-12-29',14]]);
    for(const size of trendWindows){
        const window=String(size);
        const sum=rolling({window}),avg=rolling({window,aggregation:'avg'});
        expect(sum.dates(end)).toHaveLength(size);
        expect(sum.dates(end).at(-1)).toBe(shiftDay(end,1-size));
        expect(sum.collect(end,d=>values.get(d))).toBe(size===1?0:size===3?7:21);
        expect(avg.collect(end,d=>values.get(d))).toBe(size===1?0:size===3?3.5:7);
        expect(avg.collect(end,()=>null)).toBeNull();
    }
});

it('includes the preceding days only once in background analysis and enforces valid sizes',()=>{
    const store=new TrendStore(':memory:');
    try{
        const request={kind:'video' as const,group:'position',from:shiftDay(end,-89),to:end,window:'30'};
        expect(validWindow(request)).toBe(true);
        expect(validWindow({...request,from:shiftDay(end,-90)})).toBe(false);
        expect(validWindow({...request,window:'31'})).toBe(false);
        expect(store.status(request,+clock()).total).toBe(119);
        expect(store.status({...request,window:'1'},+clock()).total).toBe(90);
    } finally {store.close();}
});

it('rejects unknown or repeated rolling options before reading report sources',async()=>{
    let reads=0;
    const app=buildApp({reader:{rows:async()=>{reads++;return [];},close:async()=>{}},clock});
    try{
        for(const path of ['keywords/k/groups/trends','keywords/k/live/trends','tags/compare','groups/position/trends','tags/trends','live/trends/daily','live/hours','live/groups/position/hours','live/videos/abc123/trend','mayor']){
            for(const bad of ['window=8','window=1&window=1','aggregation=count','aggregation=avg&aggregation=sum']){
                const res=await app.inject('/api/v1/'+path+'?'+bad);
                expect(res.statusCode,path+'?'+bad).toBe(400);
            }
        }
        expect(reads).toBe(0);
    }finally{await app.close();}
});

it('uses the full lookback for a single displayed date across report families',async()=>{
    const app=buildApp({clock,reader:{close:async()=>{},rows:async(q)=>{
        const {sql,params}=dialect.sqlToQuery(q);
        if(sql.includes('SUM(l.max_current)'))return [{the_date:'2026-12-03',tags:'[3]',sum_current:35,count_rows:1}] as any;
        if(sql.includes('FROM urt_tag '))return [{tag_id:3,tag_name:'泛藍'}] as any;
        if(sql.includes('SELECT pk,ctime,mtime,the_date')&&sql.includes('FROM urt_show_tag_date')){
            expect(params).toContain('2026-12-03');
            return [{pk:2,the_date:end,total_views:0,count_videos:1,tags_views:'{}'},
                {pk:1,the_date:'2026-12-03',total_views:35,count_videos:7,tags_views:'{"七日":35}'}] as any;
        }
        return [];
    }}});
    try{
        for(const path of ['keywords/'+encodeURIComponent('七日')+'/groups/trends','groups/position/trends','tags/trends','tags/3/trends','live/trends/daily']){
            const r=await app.inject('/api/v1/'+path+'?'+range+'&window=30&aggregation=avg');
            expect(r.statusCode,path+' '+r.body.slice(0,100)).toBe(200);
            const data=r.json().data;
            expect(data.trend).toEqual({window:30,aggregation:'avg'});
            expect(data.series[0].points,path).toEqual([{time:end,value:path.startsWith('live')?35:17.5}]);
            if(path.startsWith('keywords'))expect(data.title).toMatch(/^七日：.*30 日移動平均趨勢$/);
        }
    }finally{await app.close();}
});

it('averages the same Taipei hour and keeps unobserved hours blank',async()=>{
    const app=buildApp({clock,reader:{close:async()=>{},rows:async(q)=>{
        const {sql}=dialect.sqlToQuery(q);
        if(sql.includes('AS hour_bytes'))return [{pk:1,the_date:'2026-12-30',hour_bytes:19},{pk:2,the_date:end,hour_bytes:19}] as any;
        if(sql.includes('AS body_bytes'))return [{pk:1,body_bytes:19,hour_result:'{"00":{"views":9}}'},{pk:2,body_bytes:19,hour_result:'{"00":{"views":0}}'}] as any;
        return [];
    }}});
    try{
        for(const path of ['live/hours','live/groups/position/hours']){
            const res=await app.inject('/api/v1/'+path+'?'+range+'&window=3&aggregation=avg');
            expect(res.statusCode,res.body.slice(0,100)).toBe(200);
            const data=res.json().data;
            expect(data.trend).toEqual({window:3,aggregation:'avg'});
            expect(data.series[0].points.slice(0,2)).toEqual([{time:'2026-12-31T16:00:00.000Z',value:4.5},{time:'2026-12-31T17:00:00.000Z',value:null}]);
        }
    }finally{await app.close();}
});

it('keeps daily channel deltas distinct from cumulative counts and the reference estimate',async()=>{
    const history={'2026-12-29':{view:10},'2026-12-30':{view:16},'2026-12-31':{view:16},[end]:{view:13}};
    const app=buildApp({clock,reader:{rows:async()=>[{thedata:JSON.stringify(history)}] as any,close:async()=>{}}});
    try{
        const url='/api/v1/channels/1/trends?'+range+'&mode=observed&window=3&aggregation=';
        for(const [mode,expected] of [['avg',1],['sum',3]] as const){
            const data=(await app.inject(url+mode)).json().data;
            expect(data.rows[0]).toMatchObject({views:13,viewChange:-3,value:expected});
            expect(data.series[0].points).toEqual([{time:end,value:expected}]);
        }
    }finally{await app.close();}
});

it('preserves the default weighted ratio and aggregates daily ratios for explicit windows',async()=>{
    const app=buildApp({clock,reader:{rows:async(q)=>dialect.sqlToQuery(q).sql.includes('SELECT pk,ctime,mtime,the_date')?
        [{pk:1,the_date:'2026-12-30',total_views:40,count_videos:4},
         {pk:2,the_date:'2026-12-31',total_views:0,count_videos:0},
         {pk:3,the_date:end,total_views:30,count_videos:1}] as any:[],close:async()=>{}}});
    try{
        const url='/api/v1/tags/trends?type=average&'+range+'&window=3&aggregation=';
        expect((await app.inject('/api/v1/tags/trends?type=average&'+range)).json().data.rows[0].average).toBe(14);
        expect((await app.inject(url+'sum')).json().data.rows[0].average).toBe(40);
        expect((await app.inject(url+'avg')).json().data.rows[0].average).toBe(20);
    }finally{await app.close();}
});

it('supports the maximum city interval plus thirty-day lookback while keeping pagination',async()=>{
    const app=buildApp({clock,reader:{rows:async()=>[],close:async()=>{}}});
    try{
        const r=await app.inject('/api/v1/mayor/cities/taipei?days=366&to='+end+'&window=30&aggregation=avg&type=tags_views');
        expect(r.statusCode,r.body.slice(0,100)).toBe(200);
        const data=r.json().data;
        expect(data.trend.window).toBe(30);
        expect(data.series[0].points).toHaveLength(366);
        expect(data.bucketCoverage).toHaveLength(366);
        expect(data.rows.length).toBeLessThan(366);
    }finally{await app.close();}
});

it('reads all 149 source dates for 120 live dates with a 30-day window',async()=>{
    const rows=Array.from({length:149},(_,i)=>({pk:i+1,the_date:shiftDay(end,-i),mtime:end,payload_bytes:2,payload:'{}',payload_hash:'hash'}));
    const app=buildApp({clock,reader:{rows:async(query)=>{
        const {sql,params}=dialect.sqlToQuery(query);
        if(sql.includes('FROM tag_group'))return [{tag:'跨年'}] as any;
        if(!sql.includes('FROM urt_show_live_tag_date'))return [];
        const limit=sql.endsWith('LIMIT ?')?Number(params.at(-1)):Number(sql.match(/LIMIT (\d+)$/)?.[1]);
        return rows.slice(0,limit) as any;
    },close:async()=>{}}});
    try{
        const res=await app.inject('/api/v1/groups/holiday/live?to='+end+'&days=120&window=30');
        expect(res.statusCode).toBe(200);
        const data=res.json().data;
        expect(data.evidenceCoverage.groups[0]).toMatchObject({selectedDays:149,observedDays:149,changedDays:0});
        expect(data.rows[0].observedDays).toBe(30);
    }finally{await app.close();}
});
