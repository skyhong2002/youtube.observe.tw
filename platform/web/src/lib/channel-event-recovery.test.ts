import {withObservationLinks} from './observation-links';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {matchingEvents} from './channel-event-recovery';
import {invalidQueryRecovery} from './invalid-query-recovery';
const path='/channels/4/ai/days',date='2026-10-11',event='交通';
const search={event,date,pk:'123',item:'3',token:'private'};
const row=(item:number,base=path)=>({date,title:{value:event,href:base+'?pk=21&event='+encodeURIComponent(event)+'&item='+item}});
test('incomplete citations return to a valid day without copying unrelated parameters or invalid dates',()=>{
 const guide=invalidQueryRecovery(path,search)!;
 assert.equal(guide.href,path+'?date='+date);
 assert.ok(guide.action.includes(date));
 assert.equal(invalidQueryRecovery(path,{...search,date:'2026-02-30'})?.href,path);
 assert.equal(invalidQueryRecovery(path,{...search,date:[date,date]})?.href,path);
});
test('match only public titles from the same date and channel and keep separate citation positions',()=>{
 const found=matchingEvents(path,search,[row(0),row(1),row(2,'/channels/5/ai/days'),{...row(4),date:'2026-10-12'},row(-1)]);
 assert.deepEqual(found.map(x=>x.item),['0','1']);
 assert.deepEqual(matchingEvents(path,{...search,event:'private'},[row(0)]),[]);
 assert.deepEqual(matchingEvents(path,{...search,event:[event]},[row(0)]),[]);
});

test('the channel report exposes the event title and the citation href as separate public fields',()=>{
 const eventHref=row(0).title.href;
 const report=withObservationLinks({title:'測試',columns:[],rows:[{date,title:event,eventHref}],total:1,limit:20,offset:0},path);
 assert.deepEqual(matchingEvents(path,search,report.rows),[{href:eventHref,source:'21',item:'0',title:event}]);
});
