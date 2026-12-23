import {defaultWindow} from "@/components/people/default-window";
import Link from "next/link";
import {notFound} from "next/navigation";
import type {PeopleReport, PersonReport} from "../../../../shared/people";
import {api, rejectMalformedPayload, type Search} from "@/lib/api";
import {queryString} from "@/lib/query-string";
import {reportStyle as ui} from "@/lib/report-styles";
import {Heading, Unavailable} from "@/components/ReportUI";
import {rankingPictures, profilePicture} from "./people-pictures";
import {PeopleView} from "./PeopleView";

export async function PeopleBoard({apiPath, search, title, path}: {
    apiPath: string; path: string; search: Search; title: string; family: string; filterPath?: string;
}) {
    const [result, pictures] = await Promise.all([
        api<PeopleReport | PersonReport>(apiPath, search),
        apiPath === "people" ? rankingPictures() : undefined,
    ]);
    if (!result.ok) {
        if (result.status === 404) notFound();
        if (result.status === 422) return <>
            <Heading title={title} method={false}/>
            <p className={ui.note}>這段期間的資料量過大，請縮短觀測期間。</p>
            <Link className={ui.link} prefetch={false} href={path+queryString({...search, days:"7", offset:undefined})}>查看 7 天 →</Link>
        </>;
        return <Unavailable status={result.status} title={title}/>;
    }
    const {data, meta} = result.response;
    if (!data?.coverage || !("ranking" in data
        ? Array.isArray(data.ranking)
        : Array.isArray(data.media) && Array.isArray(data.timeline) && Array.isArray(data.trend))) {
        rejectMalformedPayload();
        return <Unavailable status={502} title={title}/>;
    }
    if ('ranking' in data && apiPath==='people') {
        const view=await defaultWindow(api,apiPath,search,{data,meta});
        return <PeopleView {...view} pictures={pictures}/>;
    }
    if ("name" in data) {
        const [view,portrait]=await Promise.all([
            defaultWindow(api,apiPath,search,{data,meta}),
            profilePicture(data.name),
        ]);
        return <PeopleView {...view} portrait={portrait}/>;
    }
    return <PeopleView data={data} meta={meta} search={search} pictures={pictures}/>;
}
