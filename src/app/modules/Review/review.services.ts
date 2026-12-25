import { prisma } from "../../shared/prisma";
import { ApiError } from "../../helpers/ApiError";
import { revalidateFrontend } from "../../utils/revalidateFrontend";
import { ReviewAdminListQuery, ReviewCreateInput, ReviewPublicListQuery } from "./review.validation";

// নামের প্রথম অংশ আর শেষ অংশের প্রথম অক্ষর (যেমন "Rahim K."), পুরো নাম দেখাই না
const shortName = (name: string) => {
    const parts = name.trim().split(/\s+/);
    return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1].charAt(0)}.` : parts[0];
};

// approve হওয়া review থেকে product-এর rating আবার হিসাব
const refreshProductRating = async (productId: string) => {
    const stats = await prisma.review.aggregate({ where: { productId, isApproved: true }, _avg: { rating: true }, _count: true });
    const product = await prisma.product.update({
        where: { id: productId },
        data: { rating: Math.round((stats._avg.rating ?? 0) * 10) / 10, reviewCount: stats._count },
        select: { slug: true },
    });
    await revalidateFrontend(["products", `product-${product.slug}`]);
};

// Public: summary + approve হওয়া review
const getForProduct = async (productId: string, query: ReviewPublicListQuery) => {
    const where = { productId, isApproved: true };
    const [groups, rows, total] = await Promise.all([
        prisma.review.groupBy({ by: ["rating"], where, _count: true }),
        prisma.review.findMany({
            where,
            orderBy: { createdAt: "desc" },
            skip: (query.page - 1) * query.limit,
            take: query.limit,
            select: { id: true, rating: true, comment: true, createdAt: true, user: { select: { name: true } } },
        }),
        prisma.review.count({ where }),
    ]);
    const breakdown = [5, 4, 3, 2, 1].map((star) => ({ star, count: groups.find((g) => g.rating === star)?._count ?? 0 }));
    const average = total ? breakdown.reduce((sum, b) => sum + b.star * b.count, 0) / total : 0;
    const recommended = total ? Math.round((breakdown.filter((b) => b.star >= 4).reduce((s, b) => s + b.count, 0) / total) * 100) : 0;
    return {
        summary: { average: Math.round(average * 10) / 10, total, recommended, breakdown },
        items: rows.map(({ user, ...r }) => ({ ...r, author: shortName(user.name) })),
        meta: { page: query.page, limit: query.limit, total, totalPages: Math.ceil(total / query.limit) },
    };
};

// Customer: একটা product-এ একটা review; আবার দিলে আগেরটা বদলায় এবং আবার approve লাগে
const create = async (userId: string, payload: ReviewCreateInput) => {
    const product = await prisma.product.findFirst({ where: { id: payload.productId, status: "ACTIVE" }, select: { id: true } });
    if (!product) throw new ApiError(404, "Product not found");

    const existing = await prisma.review.findUnique({ where: { productId_userId: { productId: payload.productId, userId } }, select: { isApproved: true } });
    const review = await prisma.review.upsert({
        where: { productId_userId: { productId: payload.productId, userId } },
        create: { ...payload, userId },
        update: { rating: payload.rating, comment: payload.comment, isApproved: false },
        select: { id: true, rating: true, comment: true, isApproved: true, createdAt: true },
    });
    if (existing?.isApproved) await refreshProductRating(payload.productId);
    return review;
};

const getAllForAdmin = async (query: ReviewAdminListQuery) => {
    const where = query.status ? { isApproved: query.status === "approved" } : {};
    const [items, total] = await Promise.all([
        prisma.review.findMany({
            where,
            orderBy: { createdAt: "desc" },
            skip: (query.page - 1) * query.limit,
            take: query.limit,
            select: {
                id: true,
                rating: true,
                comment: true,
                isApproved: true,
                createdAt: true,
                user: { select: { name: true, email: true } },
                product: { select: { name: true, slug: true } },
            },
        }),
        prisma.review.count({ where }),
    ]);
    return { items, meta: { page: query.page, limit: query.limit, total, totalPages: Math.ceil(total / query.limit) } };
};

const setApproved = async (id: string, isApproved: boolean) => {
    const review = await prisma.review.findUnique({ where: { id }, select: { productId: true } });
    if (!review) throw new ApiError(404, "Review not found");
    const updated = await prisma.review.update({ where: { id }, data: { isApproved }, select: { id: true, isApproved: true } });
    await refreshProductRating(review.productId);
    return updated;
};

const remove = async (id: string) => {
    const review = await prisma.review.findUnique({ where: { id }, select: { productId: true } });
    if (!review) throw new ApiError(404, "Review not found");
    await prisma.review.delete({ where: { id } });
    await refreshProductRating(review.productId);
    return null;
};

export const reviewService = { getForProduct, create, getAllForAdmin, setApproved, remove };
