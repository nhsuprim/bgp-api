import { prisma } from "../../shared/prisma";
import { ApiError } from "../../helpers/ApiError";
import { fileUploader } from "../../helpers/fileUploaders";
import { revalidateFrontend } from "../../utils/revalidateFrontend";
import { ClientCreateInput, ClientUpdateInput } from "./content.validation";

const orderBy = [{ order: "asc" as const }, { createdAt: "asc" as const }];

const getPublic = () => prisma.client.findMany({ where: { isActive: true }, orderBy, select: { id: true, name: true, logo: true, website: true } });

const getAll = () => prisma.client.findMany({ orderBy });

// Logo স্বচ্ছ রাখতে png
const uploadLogo = (file: Express.Multer.File) => fileUploader.uploadImage(file, { folder: "clients", maxWidth: 400, format: "png" });

const create = async (payload: ClientCreateInput, file?: Express.Multer.File) => {
    if (!file) throw new ApiError(400, "Logo is required");
    const logo = await uploadLogo(file);
    const last = await prisma.client.findFirst({ orderBy: { order: "desc" }, select: { order: true } });
    try {
        const client = await prisma.client.create({
            data: {
                name: payload.name,
                website: payload.website || null,
                isActive: payload.isActive ?? true,
                order: last ? last.order + 1 : 0,
                logo: logo.url,
                logoPublicId: logo.publicId,
            },
        });
        await revalidateFrontend(["clients"]);
        return client;
    } catch (error) {
        await fileUploader.deleteImage(logo.publicId);
        throw error;
    }
};

const update = async (id: string, payload: ClientUpdateInput, file?: Express.Multer.File) => {
    const existing = await prisma.client.findUnique({ where: { id } });
    if (!existing) throw new ApiError(404, "Client not found");
    const { website, ...rest } = payload;
    const data: Record<string, unknown> = { ...rest, ...(website !== undefined && { website: website || null }) };
    let old: string | null = null;
    if (file) {
        const logo = await uploadLogo(file);
        data.logo = logo.url;
        data.logoPublicId = logo.publicId;
        old = existing.logoPublicId;
    }
    const client = await prisma.client.update({ where: { id }, data });
    await Promise.allSettled([fileUploader.deleteImage(old), revalidateFrontend(["clients"])]);
    return client;
};

const reorder = async (ids: string[]) => {
    const found = await prisma.client.count({ where: { id: { in: ids } } });
    if (found !== ids.length) throw new ApiError(400, "Some clients were not found");
    await prisma.$transaction(ids.map((id, order) => prisma.client.update({ where: { id }, data: { order } })));
    await revalidateFrontend(["clients"]);
    return null;
};

const remove = async (id: string) => {
    const existing = await prisma.client.findUnique({ where: { id }, select: { logoPublicId: true } });
    if (!existing) throw new ApiError(404, "Client not found");
    await prisma.client.delete({ where: { id } });
    await Promise.allSettled([fileUploader.deleteImage(existing.logoPublicId), revalidateFrontend(["clients"])]);
    return null;
};

export const clientService = { getPublic, getAll, create, update, reorder, remove };
