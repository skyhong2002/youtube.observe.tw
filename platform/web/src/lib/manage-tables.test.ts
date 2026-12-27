import assert from 'node:assert/strict';
import test from 'node:test';
import {compareKeys} from '../app/admin/SortTable';
import {channelMatches,channelTableData} from '../app/admin/Channels';
import {contributions,interactions,lastSeen,type UserRow} from '../app/admin/users/Users';
import type {ManagedChannel} from '../../../shared/manage-contracts';
test('admin table sort keeps missing values last in both directions',()=>{
 const keys=[3,null,10,1];
 assert.deepEqual([...keys].sort((a,b)=>compareKeys(a,b,'desc')),[10,3,1,null]);
 assert.deepEqual([...keys].sort((a,b)=>compareKeys(a,b,'asc')),[1,3,10,null]);
 assert.deepEqual(['乙','甲',null].sort((a,b)=>compareKeys(a,b,'asc')).at(-1),null);
});
test('channel search matches titles, exact YouTube IDs and local numbers',()=>{
 const row:ManagedChannel={channelId:42,channelTitle:'公視新聞網',youtubeChannelId:'UCabcdefghijklmnopqrstuv',status:'active',tags:[],subscribers:null,videos:null,weekVideos:0,latestVideoAt:null,statsAt:null,addedAt:null};
 for(const q of ['','公視','ucabcdefghijklmnopqrstuv','42'])assert.ok(channelMatches(row,q),q);
 for(const q of ['UCabc','4','民視'])assert.ok(!channelMatches(row,q),q);
});
test('account totals and last activity combine actions with logins',()=>{
 const activity={userId:1,follows:2,saves:3,apiKeys:1,feed:true,sessions:2,editorial:{event:4,nomination:1,decision:2},keywordReviews:2,roleChanges:1,lastActiveAt:'2026-10-16T00:00:00.000Z'};
 assert.equal(interactions(activity),7);assert.equal(contributions(activity),10);assert.equal(interactions(null),null);
 const row={lastLoginAt:'2026-10-15T00:00:00.000Z',activity} as UserRow;
 assert.equal(lastSeen(row),'2026-10-16T00:00:00.000Z');assert.equal(lastSeen({...row,lastLoginAt:'2026-10-17T00:00:00.000Z'}),'2026-10-17T00:00:00.000Z');assert.equal(lastSeen({...row,activity:null}),'2026-10-15T00:00:00.000Z');
});

test('a directory refresh shows settled tags without inventing upload counts for new channels',()=>{
 const generatedAt='2026-10-11T10:00:00Z';
 const row={channelId:1,channelTitle:'甲',youtubeChannelId:'UCabcdefghijklmnopqrstuv',archived:false,tags:[1],subscribers:null,videos:null,statsAt:generatedAt,addedAt:null};
 const directory={channels:[row],tags:[{id:1,name:'原分類'}],generatedAt};
 const report={uploads:[{channelId:1,weekVideos:7,latestVideoAt:generatedAt}],generatedAt};
 const current={...directory,tags:[{id:2,name:'新分類'}],channels:[{...row,tags:[2]},{...row,channelId:2}]};
 const data=channelTableData(current,{directory,report});
 assert.deepEqual(data.tags,current.tags);
 assert.deepEqual(data.channels.map(c=>[c.channelId,c.tags,c.weekVideos]),[[1,[2],7]]);
 assert.equal(channelTableData(current,{directory:current,report}).channels.length,2);
});
