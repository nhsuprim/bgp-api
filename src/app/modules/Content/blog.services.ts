import { Prisma } from "@prisma/client";
import { prisma } from "../../shared/prisma";
import { ApiError } from "../../helpers/ApiError";
import { fileUploader } from "../../helpers/fileUploaders";
import { cleanHtml } from "../../utils/cleanHtml";
import { slugify } from "../../utils/slugify";
import { revalidateFrontend } from "../../utils/revalidateFrontend";
import { AdminPostQuery, BlogCategoryInput, BlogListQuery, NoticeInput, NoticeUpdateInput, PostCreateInput, PostUpdateInput } from "./content.validation";

const categorySelect = { select: { id: true, name: true, slug: true } } as const;
const cardSelect = {
    id: true,
    title: true,
    slug: true,
    excerpt: true,
    coverImage: true,
    publishedAt: true,
    updatedAt: true,
    category: categorySelect,
} as const;
const published = (): Prisma.BlogPostWhereInput => ({ isPublished: true, publishedAt: { lte: new Date() } });
const newestFirst = [{ publishedAt: "desc" as const }, { createdAt: "desc" as const }];

// HTML থেকে plain text-এর প্রথম অংশ (excerpt ফাঁকা থাকলে)
const makeExcerpt = (html: string, max = 220) => {
    const plain = html
        .replace(/<[^>]+>/g, " ")
        .replace(/&nbsp;/g, " ")
        .replace(/&amp;/g, "&")
        .replace(/\s+/g, " ")
        .trim();
    return plain.length > max ? `${plain.slice(0, max).replace(/\s+\S*$/, "")}…` : plain;
};

const revalidate = (...slugs: (string | null | undefined)[]) => revalidateFrontend(["blog", ...slugs.filter(Boolean).map((s) => `blog-${s}`)]);

// ---------- Public ----------

const list = async (query: BlogListQuery) => {
    const where: Prisma.BlogPostWhereInput = published();
    let category = null;
    if (query.category) {
        category = await prisma.blogCategory.findUnique({ where: { slug: query.category }, select: { id: true, name: true, slug: true } });
        if (!category) throw new ApiError(404, "Category not found");
        where.categoryId = category.id;
    }
    if (query.q) where.OR = [{ title: { contains: query.q, mode: "insensitive" } }, { excerpt: { contains: query.q, mode: "insensitive" } }];
    const [posts, total] = await Promise.all([
        prisma.blogPost.findMany({ where, orderBy: newestFirst, skip: (query.page - 1) * query.limit, take: query.limit, select: cardSelect }),
        prisma.blogPost.count({ where }),
    ]);
    return { posts, total, page: query.page, limit: query.limit, category };
};

// সব category, শুধু যেগুলোতে published post আছে, সংখ্যা সহ
const publicCategories = async () => {
    const [cats, counts] = await Promise.all([
        prisma.blogCategory.findMany({ orderBy: [{ order: "asc" }, { name: "asc" }], select: { id: true, name: true, slug: true } }),
        prisma.blogPost.groupBy({ by: ["categoryId"], where: published(), _count: { _all: true } }),
    ]);
    const map = new Map(counts.map((c) => [c.categoryId, c._count._all]));
    return cats.map((c) => ({ ...c, count: map.get(c.id) ?? 0 })).filter((c) => c.count > 0);
};

const notices = () =>
    prisma.notice.findMany({ where: { isActive: true }, orderBy: [{ order: "asc" }, { createdAt: "desc" }], select: { id: true, title: true, description: true, createdAt: true } });

// একই category-র আগে, তারপর নতুনগুলো দিয়ে ভরাট
const related = async (post: { id: string; categoryId: string | null }, take = 6) => {
    const same = post.categoryId
        ? await prisma.blogPost.findMany({ where: { ...published(), categoryId: post.categoryId, id: { not: post.id } }, orderBy: newestFirst, take, select: cardSelect })
        : [];
    if (same.length >= take) return same;
    const more = await prisma.blogPost.findMany({
        where: { ...published(), id: { notIn: [post.id, ...same.map((p) => p.id)] } },
        orderBy: newestFirst,
        take: take - same.length,
        select: cardSelect,
    });
    return [...same, ...more];
};

const latest = (take = 6) => prisma.blogPost.findMany({ where: published(), orderBy: newestFirst, take, select: cardSelect });

const getBySlug = async (slug: string) => {
    const post = await prisma.blogPost.findFirst({
        where: { slug, ...published() },
        select: { ...cardSelect, content: true, metaTitle: true, metaDescription: true, recommendCount: true, categoryId: true },
    });
    if (!post) throw new ApiError(404, "Post not found");
    const { categoryId, ...rest } = post;
    // পাশের list: category না দেখে বাকি সব blog, নতুনগুলো আগে
    const [rel, others] = await Promise.all([
        related({ id: post.id, categoryId }),
        prisma.blogPost.findMany({ where: { ...published(), id: { not: post.id } }, orderBy: newestFirst, take: 50, select: cardSelect }),
    ]);
    return { post: rest, related: rel, others };
};

const slugs = () => prisma.blogPost.findMany({ where: published(), select: { slug: true, updatedAt: true } });

// "Recommend" বোতাম: একজন বারবার চাপা browser-এ আটকানো হয়, আর route-এ rate limit আছে
const recommend = async (slug: string) => {
    const res = await prisma.blogPost.updateMany({ where: { slug, ...published() }, data: { recommendCount: { increment: 1 } } });
    if (!res.count) throw new ApiError(404, "Post not found");
    const post = await prisma.blogPost.findUniqueOrThrow({ where: { slug }, select: { recommendCount: true } });
    return { recommendCount: post.recommendCount };
};

// ---------- Admin: posts ----------

const adminList = async (query: AdminPostQuery) => {
    const where: Prisma.BlogPostWhereInput = {};
    if (query.q) where.title = { contains: query.q, mode: "insensitive" };
    if (query.categoryId) where.categoryId = query.categoryId;
    if (query.status) where.isPublished = query.status === "published";
    const [posts, total] = await Promise.all([
        prisma.blogPost.findMany({
            where,
            orderBy: { updatedAt: "desc" },
            skip: (query.page - 1) * query.limit,
            take: query.limit,
            select: { ...cardSelect, isPublished: true, recommendCount: true },
        }),
        prisma.blogPost.count({ where }),
    ]);
    return { posts, total, page: query.page, limit: query.limit };
};

const adminGet = async (id: string) => {
    const post = await prisma.blogPost.findUnique({ where: { id } });
    if (!post) throw new ApiError(404, "Post not found");
    return post;
};

const assertSlugFree = async (slug: string, excludeId?: string) => {
    const taken = await prisma.blogPost.findFirst({ where: { slug, ...(excludeId && { id: { not: excludeId } }) }, select: { id: true } });
    if (taken) throw new ApiError(409, "Another post already uses this slug");
};

const assertCategory = async (categoryId?: string | null) => {
    if (!categoryId) return;
    const found = await prisma.blogCategory.findUnique({ where: { id: categoryId }, select: { id: true } });
    if (!found) throw new ApiError(400, "Category not found");
};

const uploadCover = (file: Express.Multer.File) => fileUploader.uploadImage(file, { folder: "blog", maxWidth: 1400 });

const create = async (payload: PostCreateInput, file?: Express.Multer.File) => {
    await Promise.all([assertSlugFree(payload.slug), assertCategory(payload.categoryId)]);
    const content = cleanHtml(payload.content);
    const cover = file ? await uploadCover(file) : null;
    try {
        const post = await prisma.blogPost.create({
            data: {
                title: payload.title,
                slug: payload.slug,
                content,
                excerpt: payload.excerpt || makeExcerpt(content),
                categoryId: payload.categoryId ?? null,
                isPublished: payload.isPublished ?? false,
                publishedAt: payload.isPublished ? new Date() : null,
                metaTitle: payload.metaTitle ?? "",
                metaDescription: payload.metaDescription ?? "",
                coverImage: cover?.url ?? null,
                coverPublicId: cover?.publicId ?? null,
            },
        });
        await revalidate(post.slug);
        return post;
    } catch (error) {
        if (cover) await fileUploader.deleteImage(cover.publicId);
        throw error;
    }
};

const update = async (id: string, payload: PostUpdateInput, file?: Express.Multer.File) => {
    const existing = await prisma.blogPost.findUnique({ where: { id } });
    if (!existing) throw new ApiError(404, "Post not found");
    if (payload.slug && payload.slug !== existing.slug) await assertSlugFree(payload.slug, id);
    await assertCategory(payload.categoryId);

    const { removeCover, content: rawContent, excerpt, ...rest } = payload;
    const data: Prisma.BlogPostUncheckedUpdateInput = { ...rest };
    const content = rawContent !== undefined ? cleanHtml(rawContent) : existing.content;
    if (rawContent !== undefined) data.content = content;
    if (excerpt !== undefined || rawContent !== undefined) data.excerpt = (excerpt ?? "") || makeExcerpt(content);
    // প্রথমবার publish হলে তারিখ বসে; পরে draft করে আবার publish করলেও আসল তারিখ থাকে
    if (payload.isPublished && !existing.publishedAt) data.publishedAt = new Date();

    let oldCover: string | null = null;
    if (file) {
        const cover = await uploadCover(file);
        data.coverImage = cover.url;
        data.coverPublicId = cover.publicId;
        oldCover = existing.coverPublicId;
    } else if (removeCover) {
        data.coverImage = null;
        data.coverPublicId = null;
        oldCover = existing.coverPublicId;
    }
    const post = await prisma.blogPost.update({ where: { id }, data });
    await Promise.allSettled([fileUploader.deleteImage(oldCover), revalidate(existing.slug, post.slug)]);
    return post;
};

const remove = async (id: string) => {
    const existing = await prisma.blogPost.findUnique({ where: { id }, select: { slug: true, coverPublicId: true } });
    if (!existing) throw new ApiError(404, "Post not found");
    await prisma.blogPost.delete({ where: { id } });
    await Promise.allSettled([fileUploader.deleteImage(existing.coverPublicId), revalidate(existing.slug)]);
    return null;
};

// ---------- Admin: categories ----------

const adminCategories = async () => {
    const [cats, counts] = await Promise.all([
        prisma.blogCategory.findMany({ orderBy: [{ order: "asc" }, { name: "asc" }] }),
        prisma.blogPost.groupBy({ by: ["categoryId"], _count: { _all: true } }),
    ]);
    const map = new Map(counts.map((c) => [c.categoryId, c._count._all]));
    return cats.map((c) => ({ ...c, count: map.get(c.id) ?? 0 }));
};

const saveCategory = async (id: string | null, payload: BlogCategoryInput) => {
    const slug = payload.slug || slugify(payload.name);
    if (!slug) throw new ApiError(400, "Please give an English slug for this category");
    const taken = await prisma.blogCategory.findFirst({ where: { slug, ...(id && { id: { not: id } }) }, select: { id: true } });
    if (taken) throw new ApiError(409, "Another category already uses this slug");
    let category;
    if (id) {
        const existing = await prisma.blogCategory.findUnique({ where: { id }, select: { id: true } });
        if (!existing) throw new ApiError(404, "Category not found");
        category = await prisma.blogCategory.update({ where: { id }, data: { name: payload.name, slug } });
    } else {
        const last = await prisma.blogCategory.findFirst({ orderBy: { order: "desc" }, select: { order: true } });
        category = await prisma.blogCategory.create({ data: { name: payload.name, slug, order: last ? last.order + 1 : 0 } });
    }
    await revalidate();
    return category;
};

// Category মুছলে তার post-গুলো থাকে, শুধু category ফাঁকা হয়
const removeCategory = async (id: string) => {
    const existing = await prisma.blogCategory.findUnique({ where: { id }, select: { id: true } });
    if (!existing) throw new ApiError(404, "Category not found");
    await prisma.$transaction([prisma.blogPost.updateMany({ where: { categoryId: id }, data: { categoryId: null } }), prisma.blogCategory.delete({ where: { id } })]);
    await revalidate();
    return null;
};

// ---------- Admin: notices ----------

const adminNotices = () => prisma.notice.findMany({ orderBy: [{ order: "asc" }, { createdAt: "desc" }] });

const saveNotice = async (id: string | null, payload: NoticeInput | NoticeUpdateInput) => {
    let notice;
    if (id) {
        const existing = await prisma.notice.findUnique({ where: { id }, select: { id: true } });
        if (!existing) throw new ApiError(404, "Notice not found");
        notice = await prisma.notice.update({ where: { id }, data: payload });
    } else {
        // নতুন notice সবার উপরে
        const first = await prisma.notice.findFirst({ orderBy: { order: "asc" }, select: { order: true } });
        const p = payload as NoticeInput;
        notice = await prisma.notice.create({ data: { title: p.title, description: p.description ?? "", isActive: p.isActive ?? true, order: first ? first.order - 1 : 0 } });
    }
    await revalidate();
    return notice;
};

const removeNotice = async (id: string) => {
    const existing = await prisma.notice.findUnique({ where: { id }, select: { id: true } });
    if (!existing) throw new ApiError(404, "Notice not found");
    await prisma.notice.delete({ where: { id } });
    await revalidate();
    return null;
};

export const blogService = {
    list,
    publicCategories,
    notices,
    latest,
    getBySlug,
    slugs,
    recommend,
    adminList,
    adminGet,
    create,
    update,
    remove,
    adminCategories,
    saveCategory,
    removeCategory,
    adminNotices,
    saveNotice,
    removeNotice,
};
