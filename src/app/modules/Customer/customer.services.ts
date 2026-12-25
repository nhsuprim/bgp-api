import bcrypt from "bcrypt";
import { OrderStatus } from "@prisma/client";
import { prisma } from "../../shared/prisma";
import { ApiError } from "../../helpers/ApiError";
import { authSession } from "../../utils/authSession";
import { publicUserSelect, toSessionUser } from "../Auth/auth.services";
import { ChangePasswordInput, DeleteAccountInput, UpdateProfileInput } from "./customer.validation";

const RUNNING_STATUSES: OrderStatus[] = ["PENDING", "CONFIRMED", "PROCESSING", "SHIPPED"];
const LOST_STATUSES: OrderStatus[] = ["CANCELLED", "RETURNED"];

const toPaging = (query: Record<string, unknown>, maxLimit = 50) => {
    const page = Math.max(Number(query.page) || 1, 1);
    const limit = Math.min(Math.max(Number(query.limit) || 10, 1), maxLimit);
    return { page, limit, skip: (page - 1) * limit };
};

const orderListSelect = {
    id: true,
    orderNumber: true,
    status: true,
    total: true,
    createdAt: true,
    items: true,
} as const;

type OrderListRow = { id: string; orderNumber: string; status: OrderStatus; total: number; createdAt: Date; items: { name: string; image: string | null; quantity: number }[] };

// Card-এ প্রথম item আর মোট কয়টা item
const toOrderListItem = ({ items, ...o }: OrderListRow) => ({ ...o, items: items.slice(0, 1).map((i) => ({ name: i.name, image: i.image })), _count: { items: items.length } });

const wishlistSelect = {
    id: true,
    createdAt: true,
    product: { select: { id: true, name: true, slug: true, price: true, regularPrice: true, images: { select: { url: true } } } },
} as const;

type WishlistRow = { id: string; createdAt: Date; product: { id: string; name: string; slug: string; price: number; regularPrice: number | null; images: { url: string }[] } };

// Card-এর জন্য প্রথম ছবিটা thumbnail
const toWishlistEntry = ({ product: { images, ...product }, ...row }: WishlistRow) => ({ ...row, product: { ...product, thumbnail: images[0]?.url ?? null } });

const getDashboard = async (userId: string) => {
    const [user, totalOrders, runningOrders, spent, wishlistCount, openTickets, recentOrders, wishlist] = await Promise.all([
        prisma.user.findUnique({ where: { id: userId }, select: { rewardPoints: true } }),
        prisma.order.count({ where: { userId } }),
        prisma.order.count({ where: { userId, status: { in: RUNNING_STATUSES } } }),
        prisma.order.aggregate({ where: { userId, status: { notIn: LOST_STATUSES } }, _sum: { total: true } }),
        prisma.wishlistItem.count({ where: { userId } }),
        prisma.supportTicket.count({ where: { userId, status: "OPEN" } }),
        prisma.order.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 5, select: orderListSelect }),
        prisma.wishlistItem.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 4, select: wishlistSelect }),
    ]);

    return {
        stats: {
            totalOrders,
            runningOrders,
            amountSpent: spent._sum.total ?? 0,
            wishlistCount,
            openTickets,
            rewardPoints: user?.rewardPoints ?? 0,
        },
        recentOrders: recentOrders.map(toOrderListItem),
        wishlist: wishlist.map(toWishlistEntry),
    };
};

const getMyOrders = async (userId: string, query: Record<string, unknown>) => {
    const { page, limit, skip } = toPaging(query);
    const status = typeof query.status === "string" && query.status in OrderStatus ? (query.status as OrderStatus) : undefined;
    const where = { userId, ...(status ? { status } : {}) };

    const [items, total] = await Promise.all([
        prisma.order.findMany({ where, orderBy: { createdAt: "desc" }, skip, take: limit, select: orderListSelect }),
        prisma.order.count({ where }),
    ]);
    return { items: items.map(toOrderListItem), meta: { page, limit, total, totalPages: Math.ceil(total / limit) } };
};

const getMyWishlist = async (userId: string, query: Record<string, unknown>) => {
    const { page, limit, skip } = toPaging(query);
    const [items, total] = await Promise.all([
        prisma.wishlistItem.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, skip, take: limit, select: wishlistSelect }),
        prisma.wishlistItem.count({ where: { userId } }),
    ]);
    return { items: items.map(toWishlistEntry), meta: { page, limit, total, totalPages: Math.ceil(total / limit) } };
};

const removeFromWishlist = async (userId: string, productId: string) => {
    const { count } = await prisma.wishlistItem.deleteMany({ where: { userId, productId } });
    if (!count) throw new ApiError(404, "Item not found in wishlist");
    return null;
};

const updateProfile = async (userId: string, payload: UpdateProfileInput) => {
    if (payload.phone) {
        const taken = await prisma.user.findFirst({
            where: { phone: payload.phone, id: { not: userId }, status: { not: "DELETED" } },
            select: { id: true },
        });
        if (taken) throw new ApiError(409, "This mobile number is already in use");
    }
    const current = await prisma.user.findUnique({ where: { id: userId }, select: { phone: true } });
    // নম্বর বদলালে আবার যাচাই লাগবে
    const phoneChanged = payload.phone !== undefined && payload.phone !== current?.phone;
    const user = await prisma.user.update({
        where: { id: userId },
        data: { ...payload, ...(phoneChanged ? { phoneVerified: false } : {}) },
        select: publicUserSelect,
    });
    return toSessionUser(user);
};

// পাসওয়ার্ড বদলালে অন্য সব device logout; যে device থেকে বদলালেন সেখানে login থাকে
const changePassword = async (userId: string, sessionId: string, payload: ChangePasswordInput) => {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { password: true } });
    if (!user) throw new ApiError(404, "User not found");

    // Google দিয়ে খোলা account-এ আগে password ছিল না, তখন current লাগে না
    if (user.password) {
        const ok = payload.currentPassword ? await bcrypt.compare(payload.currentPassword, user.password) : false;
        if (!ok) throw new ApiError(400, "Current password is incorrect");
    }

    await prisma.user.update({
        where: { id: userId },
        data: { password: await bcrypt.hash(payload.newPassword, 12), tokenVersion: { increment: 1 } },
    });
    await authSession.revokeAll(userId, sessionId);
    return null;
};

// Soft delete: order history থাকে, email/phone মুক্ত হয় যাতে আবার register করা যায়
const deleteAccount = async (userId: string, payload: DeleteAccountInput) => {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { password: true } });
    if (!user) throw new ApiError(404, "User not found");

    if (user.password) {
        const ok = payload.password ? await bcrypt.compare(payload.password, user.password) : false;
        if (!ok) throw new ApiError(400, "Password is incorrect");
    } else if (payload.confirmText !== "DELETE") {
        throw new ApiError(400, 'Type "DELETE" to confirm');
    }

    await prisma.$transaction([
        prisma.address.deleteMany({ where: { userId } }),
        prisma.wishlistItem.deleteMany({ where: { userId } }),
        prisma.otp.deleteMany({ where: { userId } }),
        prisma.session.deleteMany({ where: { userId } }),
        prisma.trustedDevice.deleteMany({ where: { userId } }),
        prisma.user.update({
            where: { id: userId },
            data: {
                status: "DELETED",
                email: `deleted_${userId}@deleted.local`,
                phone: null,
                googleId: null,
                name: "Deleted user",
                avatar: null,
                avatarPublicId: null,
                tokenVersion: { increment: 1 },
            },
        }),
    ]);
    return null;
};

export const customerService = {
    getDashboard,
    getMyOrders,
    getMyWishlist,
    removeFromWishlist,
    updateProfile,
    changePassword,
    deleteAccount,
};
