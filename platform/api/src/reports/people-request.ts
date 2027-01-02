import type {Reader} from '../db/client.js';
import type {Query} from './query.js';
import type {ChannelIdentity} from './channel-identity.js';
import {channelComparison,channelInsights,peopleReport,personReport} from './people.js';

export type PeopleRequest={q:Query}&(
    {kind:'rank'|'compare'}|{kind:'person';name:string}|{kind:'channel';id:number;identity?:ChannelIdentity}
);
export function loadPeople(reader:Reader,request:PeopleRequest){
    switch(request.kind){
        case 'rank':return peopleReport(reader,request.q);
        case 'compare':return channelComparison(reader,request.q);
        case 'person':return personReport(reader,request.name,request.q);
        case 'channel':return channelInsights(reader,request.id,request.q,request.identity);
    }
}
