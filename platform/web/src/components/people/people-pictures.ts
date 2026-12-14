import {api} from "@/lib/api";
import {personPictures} from "@/lib/person-pictures";
import {parseKeywordIllustration} from "@/lib/keyword-illustration";

export async function rankingPictures() {
    const response = await api<unknown>("keywords/illustrations", {}, {optional:true}).catch(() => null);
    return personPictures(response?.ok ? response.response.data : null);
}

export async function profilePicture(name: string) {
    const result = await api<unknown>("keywords/"+encodeURIComponent(name)+"/illustration", {}, {optional:true}).catch(() => null);
    const view = parseKeywordIllustration(result?.ok ? result.response : null, name);
    return view.kind === "available" && view.picture.kind === "avatar" ? view.picture : undefined;
}
