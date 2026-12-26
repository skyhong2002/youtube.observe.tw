import {createHash} from 'node:crypto';
import {expect,it} from 'vitest';
import {MySqlDialect} from 'drizzle-orm/mysql-core';
import type {Reader,Row} from '../src/db/client.js';
import {channelAiDays} from '../src/reports/channel-ai.js';
import {BadQuery,NotFound} from '../src/reports/query.js';
import {channelEventHref} from '../../shared/channel-event-link.js';

const dialect=new MySqlDialect();
function readerFor(query:(sql:string,params:unknown[])=>Row[]):Reader{
    return {rows:async<T extends Row>(statement:Parameters<Reader['rows']>[0])=>{
        const {sql,params}=dialect.sqlToQuery(statement);
        return query(sql,params) as T[];
    },close:async()=>{}};
}
const identity={id:39,title:'甲台',status:'active',profileAvailable:true} as const;
const event='交通 A+B & C',runId='a'.repeat(64);
const common={date_from:'2026-10-12 00:00:00',date_to:'2026-10-12 23:59:59',data_type:'oneday',user_token:'CLI'};
const events=[{事件:'另一事件',videoId:[]},{事件:event,描述:'第一手摘要',人物:['人物甲'],videoId:['AbcDefGh001','AbcDefGh002','AbcDefGh003','AbcDefGh004']}];
const daily={...common,pk:7,condition_type:'all',result_json:JSON.stringify([{標題:'跨頻道事件',媒體事件:{甲台:[event]}}])};
const snapshot={plan:{table:'urt_ai_date',key:{...common,condition_type:'all'},source:[{pk:'81',u_id:39,title:'甲台',events}]}};
const selection={pk:'81',event,daily:'7',snapshot:runId};
it('follows the exact immutable channel event and verifies its inputs independently of the current channel cache',async()=>{
    const reader=readerFor((sql,params)=>{
        if(sql.includes('FROM urt_ai_date')){expect(params).toContain(7);return [daily];}
        if(sql.includes('FROM ts_ai_runs'))return [{run_id:runId,status:'published',input_json:JSON.stringify(snapshot),result_json:daily.result_json}];
        if(sql.includes('FROM urt_video'))return [
            {u_id:39,videoId:'AbcDefGh001',title:'來源影片',publishedAt:'2026-10-12 12:00:00'},
            {u_id:38,videoId:'AbcDefGh002',title:'不同頻道',publishedAt:'2026-10-12 16:00:00'},
            {u_id:39,videoId:'AbcDefGh003',title:'重複影片'},
            {u_id:39,videoId:'AbcDefGh003',title:'重複影片'}
        ];
        throw Error('Unexpected mutable query '+sql);
    });
    const href=channelEventHref({channelId:39,pk:81,event,snapshot:{dailyId:7,runId}});
    const q=Object.fromEntries(new URL(href,'https://example.org').searchParams);
    expect(q).toEqual(selection);
    const report=await channelAiDays(reader,39,q,identity);
    expect(report).toMatchObject({channelEvent:{
        channelId:39,channelTitle:'甲台',snapshot:true,date:'2026-10-12',title:event,description:'第一手摘要',related:[],people:['人物甲'],
        videos:[{title:'來源影片',publishedAt:'2026-10-12T04:00:00.000Z'},{title:null,publishedAt:null,status:'所屬頻道不符'},{title:null,status:'本地影片識別重複'},{title:null,status:'本地來源缺漏'}]
    }});
    for(const change of [{pk:'82'},{event:'另一事件'},{item:'0'},{snapshot:'b'.repeat(64)}])
        await expect(channelAiDays(reader,39,{...q,...change},identity)).rejects.toThrow(NotFound);
    await expect(channelAiDays(reader,38,q,identity)).rejects.toThrow(NotFound);
});
it('disambiguates regrouped events by their original index and never falls back for pending results',async()=>{
    let pending=0;
    const reader=readerFor((sql,params)=>{
        if(sql.includes('FROM ts_ai_runs'))return [{pk:81,pending,published:0,published_before:0}];
        if(sql.includes('MAX(pk)'))return [{pk:81}];
        if(sql.includes('FROM urt_channel_ai a')){
            expect(params).toEqual([81,39]);
            return [{...common,u_id:39,pk:81,result_json:JSON.stringify([{},{事件:event,描述:'第一筆'},{事件:event,描述:'第二筆'}])}];
        }
        throw Error('Unexpected query '+sql);
    });
    const day=await channelAiDays(reader,39,{pk:'81'},identity);
    expect(day.rows[1]).toMatchObject({title:event,eventHref:channelEventHref({channelId:39,pk:81,event,item:2})});
    const q={pk:'81',event,item:'2'};
    const report=await channelAiDays(reader,39,q,identity);
    expect(report).toMatchObject({channelEvent:{description:'第二筆',related:[{href:channelEventHref({channelId:39,pk:81,event,item:1})}]}});
    await expect(channelAiDays(reader,39,{pk:'81',event},identity)).rejects.toThrow(NotFound);
    pending=1;
    await expect(channelAiDays(reader,39,q,identity)).rejects.toThrow(NotFound);
});
it('rejects partial citations, cross-period filters and malformed selections before source reads',async()=>{
    const reader=readerFor(()=>{throw Error('Unexpected read');});
    for(const q of [{event},{item:'2'},{pk:'81',event,offset:'1'},{...selection,snapshot:['abc']},{...selection,snapshot:undefined},{...selection,daily:undefined},{...selection,date:'2026-10-12'}])
        await expect(channelAiDays(reader,39,q,identity)).rejects.toThrow(BadQuery);
});
it('attaches title evidence only to an unambiguous published event with identical video inputs and summary',async()=>{
    const videoId='AbcDefGh001',title='人物甲完成交通改善',videos=[{videoId,title,u_id:39}];
    const tone={人物:'人物甲',videoId,態度:'正面',判斷依據:'標題肯定',信心:'高',原文:title,版本:'title-tone-v1',標題雜湊:createHash('sha256').update(title).digest('base64url')};
    const base={事件:event,描述:'原摘要',人物:['人物甲'],videoId:[videoId]};
    const snapshotPlan={...snapshot.plan,source:[{pk:'81',u_id:39,title:'甲台',events:[base]}]};
    const run={
        input_json:JSON.stringify({plan:{table:'urt_channel_ai',key:{...common,u_id:39},source:videos}}),
        result_json:JSON.stringify([{...base,人物評價:[tone]}])
    };
    let runs:Row[]=[run],current=videos;
    const reader=readerFor((sql,params)=>{
        if(sql.includes('FROM urt_ai_date'))return [daily];
        if(sql.includes('JOIN urt_channel_ai c')){
            expect(sql).toContain("r.status='published'");
            expect(sql).toContain("r.updated_at<=");
            expect(params).toContain(runId);
            return runs;
        }
        if(sql.includes('FROM ts_ai_runs'))return [{run_id:runId,status:'published',input_json:JSON.stringify({plan:snapshotPlan}),result_json:daily.result_json}];
        if(sql.includes('FROM urt_video'))return current;
        throw Error('Unexpected read '+sql);
    });
    const report=()=>channelAiDays(reader,39,selection,identity);
    expect(await report()).toMatchObject({channelEvent:{evidence:[{name:'人物甲',videoId,tone:'正面',excerpt:title}]}});
    const hidden=async()=>{
        const result=await report();
        expect(result).toMatchObject({channelEvent:{description:'原摘要'}});
        expect(result).not.toHaveProperty('channelEvent.evidence');
        return result;
    };
    // The analysis' own input keeps the title it read, also after the stored title changed.
    expect(await report()).toMatchObject({channelEvent:{videos:[{title,analysisTitle:title}]}});
    current=[{...videos[0],title:title+'但質疑增加'}];
    expect(await hidden()).toMatchObject({channelEvent:{videos:[{title:title+'但質疑增加',analysisTitle:title}]}});
    current=videos;
    // Without a single matching input the title is left out, never assumed to be the current one.
    for(const changed of [[],[run,run],[{...run,input_json:'{}'}],[{...run,result_json:JSON.stringify([{...base,描述:'修訂後'}])}],
        [{...run,input_json:JSON.stringify({plan:{table:'urt_channel_ai',key:{...common,u_id:39},source:[...videos,...videos]}})}]]){
        runs=changed;
        expect(await hidden()).not.toHaveProperty('channelEvent.videos.0.analysisTitle');
    }
    for (const changed of [
        [],[run,run],[{...run,input_json:'{}'}],
        [{...run,result_json:JSON.stringify([{...base,人物評價:[tone],描述:'修訂後'}])}],
        [{...run,result_json:JSON.stringify([{...base,人物評價:[tone],videoId:[videoId,'AbcDefGh002']}])}],
        [{...run,result_json:JSON.stringify([{...base,人物評價:[{...tone,原文:'虛構摘錄'}]}])}]
    ]){runs=changed;await hidden();}
});
