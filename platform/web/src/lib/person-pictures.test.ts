import {test} from "node:test";
import assert from "node:assert/strict";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {personPictures} from "./person-pictures";
import {tagPicturePath,TAG_PICTURE_SOURCE} from "../../../shared/tag-illustration";
import {PeopleView} from "../components/people/PeopleView";
import {peopleReport,personReport,peopleMeta} from "./people-fixture";

const name = personReport.name;
const image = tagPicturePath(name,"avatar","v1");
const source = {source:TAG_PICTURE_SOURCE,status:"available",pictures:{
    [name]:{kind:"avatar",image}, 王立新:{kind:"avatar",image},
    陳春美:{kind:"avatar",image:"https://example.org/a.png"},
    潘亭芳:{kind:"logo",image:tagPicturePath("潘亭芳","visual","v1")},
}};

test("use exact avatar tags only, ignoring visuals, other names and remote paths",()=>{
    assert.deepEqual([...personPictures(source)],[[name,image]]);
    assert.equal(personPictures({...source,status:"unavailable"}).size,0);
    assert.equal(personPictures(null).size,0);
    const html=renderToStaticMarkup(createElement(PeopleView,{data:peopleReport,meta:peopleMeta,search:{},pictures:personPictures(source)}));
    assert.ok(html.includes('src="'+image+'"'));
    assert.equal(html.match(/<img /g)?.length,1);
    assert.match(html,/王立新/);
});

test("the profile heading has a portrait, with a credit in the source notes",()=>{
    const portrait={kind:"avatar" as const,label:name,image,emoji:null,attribution:{artist:"攝影者甲",pageUrl:"https://example.org/image",license:"CC BY",licenseUrl:null}};
    const html=renderToStaticMarkup(createElement(PeopleView,{data:personReport,meta:peopleMeta,search:{},portrait}));
    assert.ok(html.match(/<h1.*?<\/h1>/)?.[0].includes('src="'+image+'"'));
    assert.match(html,/攝影者甲 · CC BY/);
});

test("the profile heading still loads a portrait when the selected window has no events",()=>{
    const portrait={kind:"avatar" as const,label:name,image,emoji:null,attribution:null};
    const emptyProfile={...personReport,events:0,total:0,timeline:[],media:[]};
    const html=renderToStaticMarkup(createElement(PeopleView,{data:emptyProfile,meta:peopleMeta,search:{},portrait}));
    assert.ok(html.match(/<h1.*?<\/h1>/)?.[0].includes('src="'+image+'"'));
    assert.match(html,/這段期間尚無相關事件/);
});
