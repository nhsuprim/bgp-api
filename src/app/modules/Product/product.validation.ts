import { z } from "zod";

const objectId = z.string().regex(/^[a-f\d]{24}$/i, "Invalid id");

export const PRODUCT_STATUSES = ["DRAFT", "ACTIVE", "ARCHIVED"] as const;
export const PRODUCT_SORTS = ["latest", "price-asc", "price-desc", "best-selling", "rating", "name"] as const;

const money = z.number({ error: "Price must be a number" }).min(0, "Price cannot be negative").max(10_000_000);
const optionalMoney = money.nullable().optional();
const sku = z
    .string()
    .trim()
    .max(60)
    .transform((v) => v || null)
    .nullable()
    .optional();

// ছবির reference: আগের ছবি "existing:<publicId>", নতুন upload "new:<files-এর index>"
const imageRef = z.string().regex(/^(existing:[\w/.-]+|new:\d{1,2})$/, "Invalid image reference");

const image = z.object({ ref: imageRef, alt: z.string().trim().max(120).optional() });

const option = z.object({
    name: z.string().trim().min(1, "Option name is required").max(30),
    values: z.array(z.string().trim().min(1).max(40)).min(1, "Add at least one value").max(30),
});

const variant = z.object({
    // আগের variant হলে তার id, নতুন হলে ফাঁকা
    id: z.string().uuid().optional(),
    options: z
        .array(z.object({ name: z.string().trim().min(1).max(30), value: z.string().trim().min(1).max(40) }))
        .min(1)
        .max(5),
    sku,
    buyingPrice: optionalMoney,
    basePrice: money,
    discountPrice: optionalMoney,
    stock: z.number().int().min(0).max(1_000_000).default(0),
    imageRef: imageRef.nullable().optional(),
    isActive: z.boolean().default(true),
});

const spec = z.object({ label: z.string().trim().min(1).max(40), value: z.string().trim().min(1).max(200) });

const base = z.object({
    name: z.string({ error: "Name is required" }).trim().min(2, "Name is too short").max(160),
    slug: z.string().trim().max(120).optional(),
    sku,
    shortDescription: z.string().trim().max(500).optional(),
    description: z.string().max(200_000, "Product details is too long").optional(),
    specs: z.array(spec).max(30).optional(),
    categoryId: objectId,
    brand: z
        .string()
        .trim()
        .max(60)
        .transform((v) => v || null)
        .nullable()
        .optional(),
    tags: z.array(z.string().trim().toLowerCase().min(1).max(30)).max(20).optional(),
    images: z.array(image).max(10, "Up to 10 images").optional(),
    buyingPrice: optionalMoney,
    basePrice: money,
    discountPrice: optionalMoney,
    stock: z.number().int().min(0).max(1_000_000).optional(),
    trackStock: z.boolean().optional(),
    lowStockAlert: z.number().int().min(0).max(100_000).optional(),
    minOrderQty: z.number().int().min(1).max(1000).optional(),
    maxOrderQty: z.number().int().min(1).max(10_000).nullable().optional(),
    unit: z.string().trim().min(1).max(20).optional(),
    weight: z.number().min(0).max(1_000_000).nullable().optional(),
    options: z.array(option).max(3, "Up to 3 variant types").optional(),
    variants: z.array(variant).max(100, "Up to 100 variants").optional(),
    status: z.enum(PRODUCT_STATUSES).optional(),
    isFeatured: z.boolean().optional(),
    isBestSelling: z.boolean().optional(),
    customizationMode: z.enum(["INHERIT", "ON", "OFF"]).optional(),
    videoUrl: z
        .string()
        .trim()
        .max(300)
        .refine((v) => v === "" || /^https:\/\//i.test(v), "Video link must start with https://")
        .transform((v) => v || null)
        .nullable()
        .optional(),
    metaTitle: z.string().trim().max(70).optional(),
    metaDescription: z.string().trim().max(160).optional(),
});

type Base = z.infer<typeof base>;

// দাম, variant আর order limit-এর নিয়ম
const checkRules = (v: Partial<Base>, ctx: z.RefinementCtx) => {
    if (v.basePrice !== undefined && v.discountPrice != null && v.discountPrice >= v.basePrice) {
        ctx.addIssue({ code: "custom", path: ["discountPrice"], message: "Discounted price must be lower than base price" });
    }
    if (v.minOrderQty && v.maxOrderQty && v.maxOrderQty < v.minOrderQty) {
        ctx.addIssue({ code: "custom", path: ["maxOrderQty"], message: "Max order quantity must be at least the min quantity" });
    }
    const options = v.options ?? [];
    const variants = v.variants ?? [];
    if (options.length && !variants.length) ctx.addIssue({ code: "custom", path: ["variants"], message: "Add at least one variant" });
    if (!options.length && variants.length) ctx.addIssue({ code: "custom", path: ["options"], message: "Add variant types first" });

    const names = options.map((o) => o.name.toLowerCase());
    if (new Set(names).size !== names.length) ctx.addIssue({ code: "custom", path: ["options"], message: "Variant type names must be different" });

    const seen = new Set<string>();
    variants.forEach((variant, i) => {
        if (variant.discountPrice != null && variant.discountPrice >= variant.basePrice) {
            ctx.addIssue({ code: "custom", path: ["variants", i, "discountPrice"], message: "Discounted price must be lower than base price" });
        }
        // প্রতিটা variant-এ প্রতিটা option একবার, আর মানটা সেই option-এর তালিকায় থাকতে হবে
        const valid = variant.options.length === options.length && options.every((o) => variant.options.some((vo) => vo.name === o.name && o.values.includes(vo.value)));
        if (!valid) ctx.addIssue({ code: "custom", path: ["variants", i, "options"], message: "Variant values do not match the variant types" });

        const key = options.map((o) => variant.options.find((vo) => vo.name === o.name)?.value).join("|");
        if (seen.has(key)) ctx.addIssue({ code: "custom", path: ["variants", i], message: "The same variant is added twice" });
        seen.add(key);
    });

    const skus = [v.sku, ...variants.map((x) => x.sku)].filter(Boolean).map((s) => s!.toLowerCase());
    if (new Set(skus).size !== skus.length) ctx.addIssue({ code: "custom", path: ["variants"], message: "Each SKU must be different" });
};

const create = base.superRefine(checkRules);
const update = base.partial().superRefine(checkRules);

// "a,b,c" → ["a","b","c"] (Shop filter URL-এ comma দিয়ে আসে)
const csvList = z
    .string()
    .max(500)
    .transform((v) =>
        [
            ...new Set(
                v
                    .split(",")
                    .map((x) => x.trim())
                    .filter(Boolean),
            ),
        ].slice(0, 20),
    )
    .optional();

const listQuery = z.object({
    q: z.string().trim().max(60).optional(),
    category: z.string().trim().max(100).optional(),
    sort: z.enum(PRODUCT_SORTS).default("latest"),
    featured: z
        .enum(["true", "false"])
        .transform((v) => v === "true")
        .optional(),
    min: z.coerce.number().min(0).max(10_000_000).optional(),
    max: z.coerce.number().min(0).max(10_000_000).optional(),
    stock: z.enum(["in", "out"]).optional(),
    brand: csvList,
    color: csvList,
    page: z.coerce.number().int().min(1).max(1000).default(1),
    limit: z.coerce.number().int().min(1).max(48).default(20),
});

const adminListQuery = z.object({
    q: z.string().trim().max(60).optional(),
    status: z.enum(PRODUCT_STATUSES).optional(),
    categoryId: objectId.optional(),
    stock: z.enum(["in", "out"]).optional(),
    sort: z.enum(["newest", "oldest", "price_asc", "price_desc", "best_selling", "name"]).default("newest"),
    page: z.coerce.number().int().min(1).max(1000).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
});

const statusBody = z.object({ status: z.enum(PRODUCT_STATUSES, { error: "Invalid status" }) });
const idParam = z.object({ id: objectId });
const slugParam = z.object({ slug: z.string().trim().toLowerCase().min(1).max(120) });

export const productValidation = { create, update, listQuery, adminListQuery, statusBody, idParam, slugParam };

export type ProductCreateInput = z.infer<typeof create>;
export type ProductUpdateInput = z.infer<typeof update>;
export type ProductListQuery = z.infer<typeof listQuery>;
export type ProductAdminListQuery = z.infer<typeof adminListQuery>;
export type ProductStatus = (typeof PRODUCT_STATUSES)[number];
