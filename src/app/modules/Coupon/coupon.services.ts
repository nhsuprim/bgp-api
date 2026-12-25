import { Coupon, Prisma } from "@prisma/client";
import { prisma } from "../../shared/prisma";
import { ApiError } from "../../helpers/ApiError";
import { CouponApplyInput, CouponInput, CouponListQuery } from "./coupon.validation";

type Tx = Prisma.TransactionClient;

// Coupon যাচাইয়ের জন্য cart-এর প্রতিটা লাইন (দাম server-এ হিসাব করা)
export type CouponLine = { productId: string; categoryId: string; parentCategoryId: string | null; price: number; quantity: number };

const round = (n: number) => Math.round(n);

const isEligible = (coupon: Coupon, line: CouponLine) => {
    if (coupon.scope === "PRODUCTS") return coupon.productIds.includes(line.productId);
    if (coupon.scope === "CATEGORIES") return coupon.categoryIds.includes(line.categoryId) || (!!line.parentCategoryId && coupon.categoryIds.includes(line.parentCategoryId));
    return true;
};

const findByCode = async (code: string, db: Tx | typeof prisma = prisma) => {
    const coupon = await db.coupon.findUnique({ where: { code: code.trim().toUpperCase() } });
    if (!coupon) throw new ApiError(400, "This coupon code is not valid");
    return coupon;
};

// সব নিয়ম যাচাই করে ছাড়ের পরিমাণ দেয়; না মিললে কারণসহ 400
const evaluate = async (coupon: Coupon, lines: CouponLine[], phone: string | null, db: Tx | typeof prisma = prisma) => {
    const now = new Date();
    if (!coupon.isActive) throw new ApiError(400, "This coupon is not active");
    if (coupon.startsAt && coupon.startsAt > now) throw new ApiError(400, "This coupon is not active yet");
    if (coupon.endsAt && coupon.endsAt <= now) throw new ApiError(400, "This coupon has expired");
    if (coupon.usageLimit !== null && coupon.usedCount >= coupon.usageLimit) throw new ApiError(400, "This coupon has reached its usage limit");

    const eligible = lines.filter((l) => isEligible(coupon, l));
    if (!eligible.length) throw new ApiError(400, "This coupon does not apply to the products in your cart");
    const eligibleSubtotal = eligible.reduce((s, l) => s + l.price * l.quantity, 0);
    if (coupon.minSubtotal !== null && eligibleSubtotal < coupon.minSubtotal) {
        throw new ApiError(400, `Buy at least ৳${coupon.minSubtotal} of ${coupon.scope === "ALL" ? "products" : "eligible products"} to use this coupon`);
    }

    if (phone && coupon.perCustomerLimit !== null) {
        const used = await db.order.count({ where: { couponCode: coupon.code, status: { notIn: ["CANCELLED"] }, customer: { is: { phone } } } });
        if (used >= coupon.perCustomerLimit) throw new ApiError(400, "You have already used this coupon");
    }

    let discount = coupon.type === "PERCENT" ? (eligibleSubtotal * coupon.value) / 100 : coupon.value;
    if (coupon.maxDiscount !== null) discount = Math.min(discount, coupon.maxDiscount);
    discount = Math.min(round(discount), eligibleSubtotal);
    return { code: coupon.code, discount, eligibleSubtotal, eligibleProductIds: [...new Set(eligible.map((l) => l.productId))] };
};

// Order-এর transaction-এর ভিতরে: ব্যবহার সংখ্যা বাড়ায় (সীমা পার হলে আটকায়)
const reserve = async (tx: Tx, coupon: Coupon) => {
    const res = await tx.coupon.updateMany({
        where: { id: coupon.id, ...(coupon.usageLimit !== null && { usedCount: { lt: coupon.usageLimit } }) },
        data: { usedCount: { increment: 1 } },
    });
    if (!res.count) throw new ApiError(400, "This coupon has reached its usage limit");
};

// Order cancel হলে ব্যবহার ফেরত
const release = async (tx: Tx, code: string | null) => {
    if (!code) return;
    await tx.coupon.updateMany({ where: { code, usedCount: { gt: 0 } }, data: { usedCount: { decrement: 1 } } });
};

// Checkout-এ "Apply" চাপলে: cart-এর দাম server-এ হিসাব করে ছাড় দেখায়
const preview = async ({ code, items, phone }: CouponApplyInput) => {
    const coupon = await findByCode(code);
    const products = await prisma.product.findMany({
        where: { id: { in: [...new Set(items.map((i) => i.productId))] }, status: "ACTIVE" },
        select: { id: true, categoryId: true, options: true, variants: true, basePrice: true, discountPrice: true, category: { select: { parentId: true } } },
    });
    const lines: CouponLine[] = [];
    for (const item of items) {
        const p = products.find((x) => x.id === item.productId);
        if (!p) continue;
        const v = p.options.length ? p.variants.find((x) => x.id === item.variantId && x.isActive) : null;
        if (p.options.length && !v) continue;
        const price = v ? (v.discountPrice ?? v.basePrice) : (p.discountPrice ?? p.basePrice);
        lines.push({ productId: p.id, categoryId: p.categoryId, parentCategoryId: p.category.parentId, price, quantity: item.quantity });
    }
    const digits = phone?.replace(/\D/g, "") ?? "";
    const normalized = digits.startsWith("880") ? `0${digits.slice(3)}` : digits;
    const result = await evaluate(coupon, lines, /^01[3-9]\d{8}$/.test(normalized) ? normalized : null);
    return { ...result, description: coupon.description, type: coupon.type, value: coupon.value };
};

// ---------- Admin ----------

const statusWhere = (status: CouponListQuery["status"]): Prisma.CouponWhereInput => {
    const now = new Date();
    if (status === "inactive") return { isActive: false };
    if (status === "scheduled") return { isActive: true, startsAt: { gt: now } };
    if (status === "expired") return { isActive: true, endsAt: { lte: now } };
    if (status === "active") return { isActive: true, AND: [{ OR: [{ startsAt: null }, { startsAt: { lte: now } }] }, { OR: [{ endsAt: null }, { endsAt: { gt: now } }] }] };
    return {};
};

const getAll = async (query: CouponListQuery) => {
    const where: Prisma.CouponWhereInput = { ...statusWhere(query.status), ...(query.q && { code: { contains: query.q.toUpperCase() } }) };
    const [rows, total] = await Promise.all([
        prisma.coupon.findMany({ where, orderBy: { createdAt: "desc" }, skip: (query.page - 1) * query.limit, take: query.limit }),
        prisma.coupon.count({ where }),
    ]);
    // প্রতিটা coupon-এ কত order আর কত টাকা ছাড় গেছে (cancel বাদে)
    const stats = rows.length
        ? await prisma.order.groupBy({
              by: ["couponCode"],
              where: { couponCode: { in: rows.map((r) => r.code) }, status: { notIn: ["CANCELLED", "RETURNED"] } },
              _count: { _all: true },
              _sum: { couponDiscount: true, total: true },
          })
        : [];
    const items = rows.map((c) => {
        const s = stats.find((x) => x.couponCode === c.code);
        return { ...c, orders: s?._count._all ?? 0, discountGiven: s?._sum.couponDiscount ?? 0, salesWithCoupon: s?._sum.total ?? 0 };
    });
    return { items, meta: { page: query.page, limit: query.limit, total, totalPages: Math.ceil(total / query.limit) } };
};

const getById = async (id: string) => {
    const coupon = await prisma.coupon.findUnique({ where: { id } });
    if (!coupon) throw new ApiError(404, "Coupon not found");
    const [products, categories] = await Promise.all([
        coupon.productIds.length ? prisma.product.findMany({ where: { id: { in: coupon.productIds } }, select: { id: true, name: true, images: true, sku: true } }) : [],
        coupon.categoryIds.length ? prisma.category.findMany({ where: { id: { in: coupon.categoryIds } }, select: { id: true, name: true, parentId: true } }) : [],
    ]);
    return { ...coupon, products: products.map((p) => ({ id: p.id, name: p.name, sku: p.sku, image: p.images[0]?.url ?? null })), categories };
};

const checkRefs = async (payload: CouponInput) => {
    if (payload.productIds.length) {
        const n = await prisma.product.count({ where: { id: { in: payload.productIds } } });
        if (n !== payload.productIds.length) throw new ApiError(400, "Some selected products were not found");
    }
    if (payload.categoryIds.length) {
        const n = await prisma.category.count({ where: { id: { in: payload.categoryIds } } });
        if (n !== payload.categoryIds.length) throw new ApiError(400, "Some selected categories were not found");
    }
};

const create = async (payload: CouponInput) => {
    await checkRefs(payload);
    if (await prisma.coupon.findUnique({ where: { code: payload.code }, select: { id: true } })) throw new ApiError(409, "A coupon with this code already exists");
    return prisma.coupon.create({ data: payload });
};

const update = async (id: string, payload: CouponInput) => {
    const current = await prisma.coupon.findUnique({ where: { id } });
    if (!current) throw new ApiError(404, "Coupon not found");
    await checkRefs(payload);
    if (payload.code !== current.code) {
        if (current.usedCount > 0) throw new ApiError(400, "This coupon is already used in orders, so its code cannot be changed");
        if (await prisma.coupon.findUnique({ where: { code: payload.code }, select: { id: true } })) throw new ApiError(409, "A coupon with this code already exists");
    }
    return prisma.coupon.update({ where: { id }, data: payload });
};

const setActive = async (id: string, isActive: boolean) => {
    const res = await prisma.coupon.updateMany({ where: { id }, data: { isActive } });
    if (!res.count) throw new ApiError(404, "Coupon not found");
    return prisma.coupon.findUniqueOrThrow({ where: { id } });
};

const remove = async (id: string) => {
    const res = await prisma.coupon.deleteMany({ where: { id } });
    if (!res.count) throw new ApiError(404, "Coupon not found");
    return null;
};

export const couponService = { findByCode, evaluate, reserve, release, preview, getAll, getById, create, update, setActive, remove };
