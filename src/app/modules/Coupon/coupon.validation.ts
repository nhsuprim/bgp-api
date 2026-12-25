import { z } from "zod";

const objectId = z.string().regex(/^[a-f\d]{24}$/i, "Invalid id");
const money = z.number().min(0).max(10_000_000);
export const couponCode = z
    .string({ error: "Coupon code is required" })
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9_-]{3,30}$/, "Use 3-30 letters, numbers, - or _");

const body = z
    .object({
        code: couponCode,
        description: z
            .string()
            .trim()
            .max(200)
            .nullish()
            .transform((v) => v || null),
        type: z.enum(["PERCENT", "FIXED"]),
        value: z.number().positive("Value must be more than 0").max(10_000_000),
        maxDiscount: money.nullable().default(null),
        minSubtotal: money.nullable().default(null),
        scope: z.enum(["ALL", "PRODUCTS", "CATEGORIES"]).default("ALL"),
        productIds: z.array(objectId).max(500).default([]),
        categoryIds: z.array(objectId).max(200).default([]),
        startsAt: z.coerce.date().nullable().default(null),
        endsAt: z.coerce.date().nullable().default(null),
        usageLimit: z.number().int().min(1).max(10_000_000).nullable().default(null),
        perCustomerLimit: z.number().int().min(1).max(1000).nullable().default(1),
        isActive: z.boolean().default(true),
    })
    .superRefine((v, ctx) => {
        if (v.type === "PERCENT" && v.value > 100) ctx.addIssue({ code: "custom", path: ["value"], message: "Percent cannot be more than 100" });
        if (v.scope === "PRODUCTS" && !v.productIds.length) ctx.addIssue({ code: "custom", path: ["productIds"], message: "Choose at least one product" });
        if (v.scope === "CATEGORIES" && !v.categoryIds.length) ctx.addIssue({ code: "custom", path: ["categoryIds"], message: "Choose at least one category" });
        if (v.startsAt && v.endsAt && v.endsAt <= v.startsAt) ctx.addIssue({ code: "custom", path: ["endsAt"], message: "End time must be after start time" });
    })
    .transform((v) => ({
        ...v,
        maxDiscount: v.type === "PERCENT" ? v.maxDiscount : null,
        productIds: v.scope === "PRODUCTS" ? [...new Set(v.productIds)] : [],
        categoryIds: v.scope === "CATEGORIES" ? [...new Set(v.categoryIds)] : [],
    }));

const cartLine = z.object({ productId: objectId, variantId: z.string().max(60).nullish(), quantity: z.number().int().min(1).max(1000) });

const apply = z.object({
    code: couponCode,
    items: z.array(cartLine).min(1, "Your cart is empty").max(50),
    phone: z.string().trim().max(20).optional(),
});

const listQuery = z.object({
    q: z.string().trim().max(40).optional(),
    status: z.enum(["active", "scheduled", "expired", "inactive"]).optional(),
    page: z.coerce.number().int().min(1).max(1000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
});

const idParam = z.object({ id: objectId });

export const couponValidation = { body, apply, listQuery, idParam };
export type CouponInput = z.infer<typeof body>;
export type CouponApplyInput = z.infer<typeof apply>;
export type CouponListQuery = z.infer<typeof listQuery>;
