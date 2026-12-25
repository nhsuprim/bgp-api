import { prisma } from "../../shared/prisma";
import { ApiError } from "../../helpers/ApiError";
import { fileUploader } from "../../helpers/fileUploaders";
import { revalidateFrontend } from "../../utils/revalidateFrontend";
import { VideoCreateInput, VideoUpdateInput } from "./content.validation";

type Parsed = { provider: "YOUTUBE" | "FACEBOOK" | "VIMEO"; videoId: string | null; embedUrl: string };

// Admin-এর দেওয়া link থেকে কোন site আর iframe-এর link বের করা
export const parseVideoUrl = (raw: string): Parsed => {
    let u: URL;
    try {
        u = new URL(raw);
    } catch {
        throw new ApiError(400, "Invalid video link");
    }
    const host = u.hostname.replace(/^(www\.|m\.|mobile\.|web\.)/, "").toLowerCase();

    if (host === "youtu.be" || host.endsWith("youtube.com")) {
        let id: string | null = null;
        if (host === "youtu.be") id = u.pathname.split("/")[1] ?? null;
        else if (u.pathname === "/watch") id = u.searchParams.get("v");
        else {
            const m = u.pathname.match(/^\/(?:shorts|embed|live|v)\/([\w-]+)/);
            id = m?.[1] ?? null;
        }
        if (!id || !/^[\w-]{6,20}$/.test(id)) throw new ApiError(400, "Could not read the YouTube video id from this link");
        return { provider: "YOUTUBE", videoId: id, embedUrl: `https://www.youtube-nocookie.com/embed/${id}?rel=0` };
    }

    if (host === "vimeo.com" || host === "player.vimeo.com") {
        const id = u.pathname.match(/(\d{6,12})/)?.[1];
        if (!id) throw new ApiError(400, "Could not read the Vimeo video id from this link");
        return { provider: "VIMEO", videoId: id, embedUrl: `https://player.vimeo.com/video/${id}` };
    }

    if (host === "facebook.com" || host === "fb.watch") {
        // Facebook নিজের plugin দিয়ে যেকোনো public video/reel চালায়
        const clean = `${u.origin}${u.pathname}${u.pathname === "/watch/" || u.pathname === "/watch" ? u.search : ""}`;
        const id = u.searchParams.get("v") ?? u.pathname.match(/\/(?:videos|reel|reels)\/(?:[\w.-]+\/)?(\d+)/)?.[1] ?? null;
        return { provider: "FACEBOOK", videoId: id, embedUrl: `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(clean)}&show_text=false` };
    }

    throw new ApiError(400, "Use a YouTube, Facebook or Vimeo video link");
};

const orderBy = [{ order: "asc" as const }, { createdAt: "desc" as const }];
const publicSelect = { id: true, title: true, url: true, provider: true, videoId: true, embedUrl: true, thumbnail: true } as const;

const uploadThumb = (file: Express.Multer.File) => fileUploader.uploadImage(file, { folder: "works", maxWidth: 960 });

const getPublic = () => prisma.workVideo.findMany({ where: { isActive: true }, orderBy, select: publicSelect });

const getAll = () => prisma.workVideo.findMany({ orderBy });

const create = async (payload: VideoCreateInput, file?: Express.Multer.File) => {
    const parsed = parseVideoUrl(payload.url);
    const thumb = file ? await uploadThumb(file) : null;
    const first = await prisma.workVideo.findFirst({ orderBy: { order: "asc" }, select: { order: true } });
    try {
        const video = await prisma.workVideo.create({
            data: {
                title: payload.title,
                url: payload.url,
                ...parsed,
                isActive: payload.isActive ?? true,
                order: first ? first.order - 1 : 0,
                thumbnail: thumb?.url ?? null,
                thumbnailId: thumb?.publicId ?? null,
            },
        });
        await revalidateFrontend(["works"]);
        return video;
    } catch (error) {
        if (thumb) await fileUploader.deleteImage(thumb.publicId);
        throw error;
    }
};

const update = async (id: string, payload: VideoUpdateInput, file?: Express.Multer.File) => {
    const existing = await prisma.workVideo.findUnique({ where: { id } });
    if (!existing) throw new ApiError(404, "Video not found");
    const { removeThumbnail, url, ...rest } = payload;
    const data: Record<string, unknown> = { ...rest };
    if (url !== undefined && url !== existing.url) Object.assign(data, { url }, parseVideoUrl(url));
    let old: string | null = null;
    if (file) {
        const thumb = await uploadThumb(file);
        Object.assign(data, { thumbnail: thumb.url, thumbnailId: thumb.publicId });
        old = existing.thumbnailId;
    } else if (removeThumbnail) {
        Object.assign(data, { thumbnail: null, thumbnailId: null });
        old = existing.thumbnailId;
    }
    const video = await prisma.workVideo.update({ where: { id }, data });
    await Promise.allSettled([fileUploader.deleteImage(old), revalidateFrontend(["works"])]);
    return video;
};

const reorder = async (ids: string[]) => {
    const found = await prisma.workVideo.count({ where: { id: { in: ids } } });
    if (found !== ids.length) throw new ApiError(400, "Some videos were not found");
    await prisma.$transaction(ids.map((id, order) => prisma.workVideo.update({ where: { id }, data: { order } })));
    await revalidateFrontend(["works"]);
    return null;
};

const remove = async (id: string) => {
    const existing = await prisma.workVideo.findUnique({ where: { id }, select: { thumbnailId: true } });
    if (!existing) throw new ApiError(404, "Video not found");
    await prisma.workVideo.delete({ where: { id } });
    await Promise.allSettled([fileUploader.deleteImage(existing.thumbnailId), revalidateFrontend(["works"])]);
    return null;
};

export const videoService = { getPublic, getAll, create, update, reorder, remove };
