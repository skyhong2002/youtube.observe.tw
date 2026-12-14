import {TAG_PICTURE_SOURCE, tagPicturePath, validTagLabel, validTagPictureRevision} from "../../../shared/tag-illustration";

/** Never substitute a similarly named tag, an organisation logo or a place illustration. */
export function personPictures(data: unknown): Map<string, string> {
    const result = new Map<string, string>();
    const body = data as {source?: unknown; status?: unknown; pictures?: unknown} | null;
    if (body?.source !== TAG_PICTURE_SOURCE || body.status !== "available" ||
        !body.pictures || typeof body.pictures !== "object" || Array.isArray(body.pictures)) return result;
    for (const [name, entry] of Object.entries(body.pictures)) {
        if (!validTagLabel(name) || entry?.kind !== "avatar" || typeof entry.image !== "string") continue;
        const revision = entry.image.split("/").at(-1);
        if (validTagPictureRevision(revision) && revision !== "." && revision !== ".." &&
            entry.image === tagPicturePath(name, "avatar", revision)) result.set(name, entry.image);
    }
    return result;
}
