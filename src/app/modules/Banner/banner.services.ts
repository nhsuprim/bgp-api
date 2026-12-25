import { BannerType } from "@prisma/client";
import { prisma } from "../../shared/prisma";
import { ApiError } from "../../helpers/ApiError";
import { fileUploader } from "../../helpers/fileUploaders";
import { revalidateFrontend } from "../../utils/revalidateFrontend";
import { BannerCreateInput, BannerUpdateInput } from "./banner.validation";

const publicSelect = { id: true, title: true, image: true, href: true } as const;
const orderBy = [{ order: "asc" as const }, { createdAt: "asc" as const }];

// Slider চওড়া, post card ছোট
const IMAGE_WIDTH: Record<BannerType, number> = { HERO: 1720, POST_CARD: 1000 };

// নিচের Bottom Banner সারিতে সর্বোচ্চ ৩টা। একটা active card সবসময় slider-এর পাশে থাকে, তাই মোট active সর্বোচ্চ ৪
const BOTTOM_LIMIT = 3;
const assertBottomRoom = async (exceptId?: string) => {
    const active = await prisma.banner.count({ where: { type: "POST_CARD", isActive: true, ...(exceptId && { id: { not: exceptId } }) } });
    if (active > BOTTOM_LIMIT) throw new ApiError(400, `Only ${BOTTOM_LIMIT} bottom banners can be active. Hide one first`);
};

// Homepage: slider + পাশের card + নিচের Bottom Banner সারি
const getHome = async () => {
    const [slides, cards] = await Promise.all([
        prisma.banner.findMany({ where: { type: "HERO", isActive: true }, orderBy, select: publicSelect }),
        prisma.banner.findMany({ where: { type: "POST_CARD", isActive: true }, orderBy, select: { ...publicSelect, isSide: true } }),
    ]);
    // কোনোটা "Beside slider" না থাকলে প্রথম active card পাশে বসে, যাতে slider-এর পাশ ফাঁকা না থাকে
    const side = cards.find((c) => c.isSide) ?? cards[0] ?? null;
    const strip = (c: (typeof cards)[number]) => ({ id: c.id, title: c.title, image: c.image, href: c.href });
    return { slides, sideCard: side && strip(side), postCards: cards.filter((c) => c.id !== side?.id).slice(0, BOTTOM_LIMIT).map(strip) };
};

const getAll = (type?: BannerType) => prisma.banner.findMany({ where: type ? { type } : {}, orderBy });

const create = async (payload: BannerCreateInput, file?: Express.Multer.File) => {
    if (!file) throw new ApiError(400, "Banner image is required");
    if (payload.type === "POST_CARD" && (payload.isActive ?? true)) await assertBottomRoom();
    const image = await fileUploader.uploadImage(file, { folder: "banners", maxWidth: IMAGE_WIDTH[payload.type] });
    const last = await prisma.banner.findFirst({ where: { type: payload.type }, orderBy: { order: "desc" }, select: { order: true } });
    // প্রথম post card নিজে থেকেই slider-এর পাশে বসে
    const hasSide = payload.type === "POST_CARD" && (await prisma.banner.count({ where: { type: "POST_CARD", isSide: true } })) > 0;

    try {
        const banner = await prisma.banner.create({
            data: {
                type: payload.type,
                title: payload.title,
                href: payload.href ?? null,
                isActive: payload.isActive ?? true,
                isSide: payload.type === "POST_CARD" && !hasSide,
                order: payload.order ?? (last ? last.order + 1 : 0),
                image: image.url,
                imagePublicId: image.publicId,
            },
        });
        await revalidateFrontend(["banners"]);
        return banner;
    } catch (error) {
        await fileUploader.deleteImage(image.publicId); // DB-তে না গেলে ফাইলও রাখি না
        throw error;
    }
};

const update = async (id: string, payload: BannerUpdateInput, file?: Express.Multer.File) => {
    const existing = await prisma.banner.findUnique({ where: { id } });
    if (!existing) throw new ApiError(404, "Banner not found");

    if (existing.type === "POST_CARD" && payload.isActive && !existing.isActive) await assertBottomRoom(id);

    const data: Record<string, unknown> = { ...payload };
    let oldPublicId: string | null = null;
    if (file) {
        const image = await fileUploader.uploadImage(file, { folder: "banners", maxWidth: IMAGE_WIDTH[existing.type] });
        data.image = image.url;
        data.imagePublicId = image.publicId;
        oldPublicId = existing.imagePublicId;
    }

    const banner = await prisma.banner.update({ where: { id }, data });
    await Promise.allSettled([fileUploader.deleteImage(oldPublicId), revalidateFrontend(["banners"])]);
    return banner;
};

// একটা post card-কে slider-এর পাশে বসাই; বাকিগুলো থেকে isSide সরে যায়
const setSide = async (id: string) => {
    const card = await prisma.banner.findUnique({ where: { id }, select: { type: true, isActive: true } });
    if (!card) throw new ApiError(404, "Post card not found");
    if (card.type !== "POST_CARD") throw new ApiError(400, "Only a post card can be shown beside the slider");
    if (!card.isActive) await assertBottomRoom(id);

    await prisma.$transaction([
        prisma.banner.updateMany({ where: { type: "POST_CARD", isSide: true }, data: { isSide: false } }),
        prisma.banner.update({ where: { id }, data: { isSide: true, isActive: true } }),
    ]);
    await revalidateFrontend(["banners"]);
    return null;
};

// ids যে ক্রমে আসে সেই ক্রমে order বসে
const reorder = async (ids: string[]) => {
    const found = await prisma.banner.count({ where: { id: { in: ids } } });
    if (found !== ids.length) throw new ApiError(400, "Some banners were not found");
    await prisma.$transaction(ids.map((id, order) => prisma.banner.update({ where: { id }, data: { order } })));
    await revalidateFrontend(["banners"]);
    return null;
};

const remove = async (id: string) => {
    const existing = await prisma.banner.findUnique({ where: { id }, select: { imagePublicId: true } });
    if (!existing) throw new ApiError(404, "Banner not found");
    await prisma.banner.delete({ where: { id } });
    await Promise.allSettled([fileUploader.deleteImage(existing.imagePublicId), revalidateFrontend(["banners"])]);
    return null;
};

export const bannerService = { getHome, getAll, create, update, setSide, reorder, remove };
