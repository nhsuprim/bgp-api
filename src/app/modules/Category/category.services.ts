import { prisma } from "../../shared/prisma";
import { ApiError } from "../../helpers/ApiError";
import { fileUploader } from "../../helpers/fileUploaders";
import { revalidateFrontend } from "../../utils/revalidateFrontend";
import { slugify } from "../../utils/slugify";
import { CategoryCreateInput, CategoryUpdateInput } from "./category.validation";

// MongoDB: parentId না থাকা (unset) আর null দুটোই mother category
const isMother = { OR: [{ parentId: null }, { parentId: { isSet: false } }] };

const cardSelect = { id: true, name: true, slug: true, image: true, order: true } as const;

// সব active category (category page, sitemap ইত্যাদির জন্য)
const getTree = () =>
    prisma.category.findMany({
        where: { ...isMother, isActive: true },
        orderBy: [{ order: "asc" }, { createdAt: "asc" }],
        select: {
            ...cardSelect,
            children: {
                where: { isActive: true },
                orderBy: [{ order: "asc" }, { createdAt: "asc" }],
                select: cardSelect,
            },
        },
    });

// Header menu: active + showInHeader চালু থাকা mother ও child
const getHeaderMenu = () =>
    prisma.category.findMany({
        where: { ...isMother, isActive: true, showInHeader: true },
        orderBy: [{ order: "asc" }, { createdAt: "asc" }],
        select: {
            ...cardSelect,
            children: {
                where: { isActive: true, showInHeader: true },
                orderBy: [{ order: "asc" }, { createdAt: "asc" }],
                select: cardSelect,
            },
        },
    });

// Homepage "Featured Categories": isFeatured চালু থাকা active category (mother বা child)।
// Child-এর mother লুকানো থাকলে সেটা বাদ।
const getFeatured = async () => {
    const items = await prisma.category.findMany({
        where: { isFeatured: true, isActive: true },
        orderBy: [{ order: "asc" }, { createdAt: "asc" }],
        select: { id: true, name: true, slug: true, image: true, parent: { select: { isActive: true } } },
    });
    return items.filter((c) => !c.parent || c.parent.isActive).map(({ parent: _parent, ...rest }) => rest);
};

// Category page: active category + তার active child + parent (breadcrumb)
const getBySlug = async (slug: string) => {
    const category = await prisma.category.findFirst({
        where: { slug, isActive: true },
        select: {
            ...cardSelect,
            parent: { select: { id: true, name: true, slug: true, isActive: true } },
            children: {
                where: { isActive: true },
                orderBy: [{ order: "asc" }, { createdAt: "asc" }],
                select: cardSelect,
            },
        },
    });
    // parent লুকানো থাকলে child-ও দেখাই না
    if (!category || (category.parent && !category.parent.isActive)) throw new ApiError(404, "Category not found");
    const { parent, ...rest } = category;
    return { ...rest, parent: parent ? { id: parent.id, name: parent.name, slug: parent.slug } : null };
};

// Header search: নামে খোঁজা (case-insensitive)
const search = (q: string, limit: number) =>
    prisma.category.findMany({
        where: { isActive: true, name: { contains: q, mode: "insensitive" } },
        orderBy: [{ order: "asc" }, { name: "asc" }],
        take: limit,
        select: { ...cardSelect, parent: { select: { name: true } } },
    });

// Admin: সব (inactive সহ)
const getAllForAdmin = () =>
    prisma.category.findMany({
        where: isMother,
        orderBy: [{ order: "asc" }, { createdAt: "asc" }],
        select: {
            ...cardSelect,
            isActive: true,
            showInHeader: true,
            isFeatured: true,
            parentId: true,
            children: {
                orderBy: [{ order: "asc" }, { createdAt: "asc" }],
                select: { ...cardSelect, isActive: true, showInHeader: true, isFeatured: true, parentId: true },
            },
        },
    });

const uniqueSlug = async (source: string, excludeId?: string) => {
    const base = slugify(source);
    if (!base) throw new ApiError(400, "Invalid slug");
    let slug = base;
    for (let i = 2; ; i++) {
        const taken = await prisma.category.findFirst({
            where: { slug, ...(excludeId ? { id: { not: excludeId } } : {}) },
            select: { id: true },
        });
        if (!taken) return slug;
        slug = `${base}-${i}`;
    }
};

// শুধু দুই স্তর: parent অবশ্যই mother হতে হবে
const assertValidParent = async (parentId: string, selfId?: string) => {
    if (parentId === selfId) throw new ApiError(400, "A category cannot be its own parent");
    const parent = await prisma.category.findUnique({ where: { id: parentId }, select: { parentId: true } });
    if (!parent) throw new ApiError(404, "Parent category not found");
    if (parent.parentId) throw new ApiError(400, "Only mother categories can have child categories");
    if (selfId) {
        const hasChildren = await prisma.category.count({ where: { parentId: selfId } });
        if (hasChildren) throw new ApiError(400, "This category has child categories, so it must stay a mother category");
    }
};

const create = async (payload: CategoryCreateInput, file?: Express.Multer.File) => {
    if (payload.parentId) await assertValidParent(payload.parentId);
    const slug = await uniqueSlug(payload.slug || payload.name);
    const image = file ? await fileUploader.uploadImage(file, { folder: "categories", maxWidth: 400 }) : null;

    const category = await prisma.category.create({
        data: {
            name: payload.name,
            slug,
            parentId: payload.parentId ?? null,
            order: payload.order ?? 0,
            isActive: payload.isActive ?? true,
            showInHeader: payload.showInHeader ?? true,
            isFeatured: payload.isFeatured ?? false,
            image: image?.url ?? null,
            imagePublicId: image?.publicId ?? null,
        },
    });
    await revalidateFrontend(["categories"]);
    return category;
};

const update = async (id: string, payload: CategoryUpdateInput, file?: Express.Multer.File) => {
    const existing = await prisma.category.findUnique({ where: { id } });
    if (!existing) throw new ApiError(404, "Category not found");
    if (payload.parentId) await assertValidParent(payload.parentId, id);

    const { removeImage, slug, ...rest } = payload;
    const data: Record<string, unknown> = { ...rest };
    if (slug !== undefined) data.slug = await uniqueSlug(slug || payload.name || existing.name, id);

    let oldPublicId: string | null = null;
    if (file) {
        const image = await fileUploader.uploadImage(file, { folder: "categories", maxWidth: 400 });
        data.image = image.url;
        data.imagePublicId = image.publicId;
        oldPublicId = existing.imagePublicId;
    } else if (removeImage) {
        data.image = null;
        data.imagePublicId = null;
        oldPublicId = existing.imagePublicId;
    }

    const category = await prisma.category.update({ where: { id }, data });
    await Promise.allSettled([fileUploader.deleteImage(oldPublicId), revalidateFrontend(["categories", `category-${existing.slug}`])]);
    return category;
};

const remove = async (id: string) => {
    const existing = await prisma.category.findUnique({ where: { id }, select: { slug: true, imagePublicId: true } });
    if (!existing) throw new ApiError(404, "Category not found");

    const children = await prisma.category.count({ where: { parentId: id } });
    if (children) throw new ApiError(400, "Delete or move its child categories first");

    await prisma.category.delete({ where: { id } });
    await Promise.allSettled([fileUploader.deleteImage(existing.imagePublicId), revalidateFrontend(["categories"])]);
    return null;
};

export const categoryService = { getTree, getHeaderMenu, getFeatured, getBySlug, search, getAllForAdmin, create, update, remove };
