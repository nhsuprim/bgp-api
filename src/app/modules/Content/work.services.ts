import { prisma } from "../../shared/prisma";
import { ApiError } from "../../helpers/ApiError";
import { fileUploader } from "../../helpers/fileUploaders";
import { revalidateFrontend } from "../../utils/revalidateFrontend";
import { WorkCreateInput, WorkUpdateInput } from "./content.validation";

type GalleryImage = { url: string; publicId: string; width: number; height: number };
const orderBy = [{ order: "asc" as const }, { createdAt: "desc" as const }];
const publicSelect = { id: true, title: true, description: true, images: true, href: true } as const;

// refs-এর ক্রমে gallery: আগের ছবি রাখি, নতুন ফাইল upload করি
const buildImages = async (refs: WorkCreateInput["images"], files: Express.Multer.File[], existing: GalleryImage[]) => {
    const uploaded = new Map<number, GalleryImage>();
    const images: GalleryImage[] = [];
    try {
        for (const { ref } of refs) {
            if (ref.startsWith("existing:")) {
                const found = existing.find((img) => img.publicId === ref.slice("existing:".length));
                if (!found) throw new ApiError(400, "An image was not found. Please reload and try again");
                images.push(found);
            } else {
                const index = Number(ref.slice("new:".length));
                const file = files[index];
                if (!file) throw new ApiError(400, "An uploaded image is missing");
                if (!uploaded.has(index)) {
                    const { url, publicId, width, height } = await fileUploader.uploadImage(file, { folder: "works", maxWidth: 1400 });
                    uploaded.set(index, { url, publicId, width, height });
                }
                images.push(uploaded.get(index)!);
            }
        }
    } catch (error) {
        await Promise.allSettled([...uploaded.values()].map((u) => fileUploader.deleteImage(u.publicId)));
        throw error;
    }
    return { images, newIds: [...uploaded.values()].map((u) => u.publicId) };
};

const getPublic = () => prisma.workItem.findMany({ where: { isActive: true, images: { isEmpty: false } }, orderBy, select: publicSelect });

const getAll = () => prisma.workItem.findMany({ orderBy });

const create = async (payload: WorkCreateInput, files: Express.Multer.File[]) => {
    const { images, newIds } = await buildImages(payload.images, files, []);
    // নতুন কাজ সবার আগে
    const first = await prisma.workItem.findFirst({ orderBy: { order: "asc" }, select: { order: true } });
    try {
        const item = await prisma.workItem.create({
            data: {
                title: payload.title,
                description: payload.description ?? "",
                href: payload.href || null,
                isActive: payload.isActive ?? true,
                order: first ? first.order - 1 : 0,
                images,
            },
        });
        await revalidateFrontend(["works"]);
        return item;
    } catch (error) {
        await Promise.allSettled(newIds.map((id) => fileUploader.deleteImage(id)));
        throw error;
    }
};

const update = async (id: string, payload: WorkUpdateInput, files: Express.Multer.File[]) => {
    const existing = await prisma.workItem.findUnique({ where: { id } });
    if (!existing) throw new ApiError(404, "Work not found");
    const { images: refs, href, ...rest } = payload;
    const data: Record<string, unknown> = { ...rest, ...(href !== undefined && { href: href || null }) };
    let removed: string[] = [];
    if (refs) {
        const { images } = await buildImages(refs, files, existing.images);
        data.images = images;
        const keep = new Set(images.map((i) => i.publicId));
        removed = existing.images.filter((i) => !keep.has(i.publicId)).map((i) => i.publicId);
    }
    const item = await prisma.workItem.update({ where: { id }, data });
    await Promise.allSettled([...removed.map((p) => fileUploader.deleteImage(p)), revalidateFrontend(["works"])]);
    return item;
};

const reorder = async (ids: string[]) => {
    const found = await prisma.workItem.count({ where: { id: { in: ids } } });
    if (found !== ids.length) throw new ApiError(400, "Some items were not found");
    await prisma.$transaction(ids.map((id, order) => prisma.workItem.update({ where: { id }, data: { order } })));
    await revalidateFrontend(["works"]);
    return null;
};

const remove = async (id: string) => {
    const existing = await prisma.workItem.findUnique({ where: { id }, select: { images: true } });
    if (!existing) throw new ApiError(404, "Work not found");
    await prisma.workItem.delete({ where: { id } });
    await Promise.allSettled([...existing.images.map((i) => fileUploader.deleteImage(i.publicId)), revalidateFrontend(["works"])]);
    return null;
};

export const workService = { getPublic, getAll, create, update, reorder, remove };
