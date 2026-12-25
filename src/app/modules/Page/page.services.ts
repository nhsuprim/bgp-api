import { prisma } from "../../shared/prisma";
import { ApiError } from "../../helpers/ApiError";
import { revalidateFrontend } from "../../utils/revalidateFrontend";
import { cleanHtml } from "../../utils/cleanHtml";
import { PageCreateInput, PageUpdateInput } from "./page.validation";

const listSelect = { id: true, title: true, slug: true, content: true, metaTitle: true, metaDescription: true, isPublished: true, updatedAt: true } as const;

const getAll = () => prisma.page.findMany({ orderBy: { updatedAt: "desc" }, select: listSelect });

const getById = async (id: string) => {
    const page = await prisma.page.findUnique({ where: { id }, select: listSelect });
    if (!page) throw new ApiError(404, "Page not found");
    return page;
};

// Public: শুধু published
const getBySlug = async (slug: string) => {
    const page = await prisma.page.findFirst({ where: { slug, isPublished: true }, select: listSelect });
    if (!page) throw new ApiError(404, "Page not found");
    return page;
};

// Site Map page-এর জন্য: নাম + slug
const getPublicList = () => prisma.page.findMany({ where: { isPublished: true }, orderBy: { title: "asc" }, select: { title: true, slug: true } });

const getPublishedSlugs = () => prisma.page.findMany({ where: { isPublished: true }, select: { slug: true } });

const assertSlugFree = async (slug: string, excludeId?: string) => {
    const taken = await prisma.page.findFirst({ where: { slug, ...(excludeId ? { id: { not: excludeId } } : {}) }, select: { id: true } });
    if (taken) throw new ApiError(409, "Another page already uses this slug");
};

const create = async (payload: PageCreateInput) => {
    await assertSlugFree(payload.slug);
    const page = await prisma.page.create({
        data: {
            title: payload.title,
            slug: payload.slug,
            content: cleanHtml(payload.content),
            metaTitle: payload.metaTitle ?? "",
            metaDescription: payload.metaDescription ?? "",
            isPublished: payload.isPublished ?? false,
        },
        select: listSelect,
    });
    await revalidateFrontend(["pages", `page-${page.slug}`]);
    return page;
};

const update = async (id: string, payload: PageUpdateInput) => {
    const existing = await prisma.page.findUnique({ where: { id }, select: { slug: true } });
    if (!existing) throw new ApiError(404, "Page not found");
    if (payload.slug && payload.slug !== existing.slug) await assertSlugFree(payload.slug, id);

    const data = { ...payload, ...(payload.content !== undefined ? { content: cleanHtml(payload.content) } : {}) };
    const page = await prisma.page.update({ where: { id }, data, select: listSelect });
    await revalidateFrontend(["pages", `page-${existing.slug}`, `page-${page.slug}`]);
    return page;
};

const remove = async (id: string) => {
    const existing = await prisma.page.findUnique({ where: { id }, select: { slug: true } });
    if (!existing) throw new ApiError(404, "Page not found");
    await prisma.page.delete({ where: { id } });
    await revalidateFrontend(["pages", `page-${existing.slug}`]);
    return null;
};

export const pageService = { getPublicList, getAll, getById, getBySlug, getPublishedSlugs, create, update, remove };
