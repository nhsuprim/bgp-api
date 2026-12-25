import crypto from "crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "../../shared/prisma";
import { ApiError } from "../../helpers/ApiError";
import { fileUploader, jpgUrl } from "../../helpers/fileUploaders";
import { env } from "../../config/env";
import { revalidateFrontend } from "../../utils/revalidateFrontend";
import { slugify } from "../../utils/slugify";
import { cleanHtml } from "../../utils/cleanHtml";
import { ProductAdminListQuery, ProductCreateInput, ProductListQuery, ProductStatus, ProductUpdateInput } from "./product.validation";

const IMAGE_WIDTH = 1200;
const SECTION_LIMIT = 12;

// Card-এ যা লাগে (home, list, related)
const cardSelect = {
    id: true,
    name: true,
    slug: true,
    price: true,
    regularPrice: true,
    images: true,
    options: true,
    rating: true,
    reviewCount: true,
    categoryId: true,
    customizationMode: true,
    stock: true,
    trackStock: true,
    category: { select: { parentId: true } },
} as const;
type CardRow = Prisma.ProductGetPayload<{ select: typeof cardSelect }>;

// Order-এর সময় ছবি/লেখা/Design লাগে এমন category (Product page setting থেকে)
export const customizationCategoryIds = async () => {
    const setting = await prisma.productPageSetting.findUnique({ where: { key: "main" }, select: { customization: true } });
    const c = setting?.customization;
    if (!c || !(c.imageEnabled || c.textEnabled || (c.designEnabled && c.designOptions.length))) return null;
    return new Set(c.categoryIds);
};

export const needsCustomization = (p: Pick<CardRow, "categoryId" | "customizationMode" | "category">, ids: Set<string> | null) => {
    if (!ids || p.customizationMode === "OFF") return false;
    return p.customizationMode === "ON" || ids.has(p.categoryId) || Boolean(p.category.parentId && ids.has(p.category.parentId));
};

// variant বা customization থাকলে card থেকে সরাসরি cart-এ নয়, product page-এ গিয়ে বাছাই করতে হয়
const cardMapper = async () => {
    const ids = await customizationCategoryIds();
    return ({ images, options, categoryId, customizationMode, category, stock, trackStock, ...p }: CardRow) => ({
        ...p,
        thumbnail: images[0]?.url ?? null,
        inStock: !trackStock || stock > 0,
        hasVariants: options.length > 0 || needsCustomization({ categoryId, customizationMode, category }, ids),
    });
};

// Site-এ দেখানোর যোগ্য: ACTIVE, আর category (ও তার mother) চালু
const visibleWhere = async (): Promise<Prisma.ProductWhereInput> => {
    const hidden = await prisma.category.findMany({ where: { isActive: false }, select: { id: true } });
    const hiddenIds = hidden.map((c) => c.id);
    if (!hiddenIds.length) return { status: "ACTIVE" };
    const hiddenChildren = await prisma.category.findMany({ where: { parentId: { in: hiddenIds } }, select: { id: true } });
    return { status: "ACTIVE", categoryId: { notIn: [...hiddenIds, ...hiddenChildren.map((c) => c.id)] } };
};

const SORTS: Record<ProductListQuery["sort"], Prisma.ProductOrderByWithRelationInput[]> = {
    latest: [{ createdAt: "desc" }],
    "price-asc": [{ price: "asc" }],
    "price-desc": [{ price: "desc" }],
    "best-selling": [{ isBestSelling: "desc" }, { soldCount: "desc" }, { createdAt: "desc" }],
    rating: [{ rating: "desc" }, { reviewCount: "desc" }],
    name: [{ name: "asc" }],
};

// ---------- Public ----------

// Variant option-এর নাম যেগুলোকে "Color" ধরা হয়
const COLOR_NAMES = ["color", "colour", "colors", "colours", "রং", "রঙ"];
const isColorOption = (name: string) => COLOR_NAMES.includes(name.trim().toLowerCase());
// DB-তে নাম যেভাবে লেখা থাকতে পারে: color, Color, COLOR
const COLOR_NAME_FORMS = COLOR_NAMES.flatMap((n) => [n, n[0].toUpperCase() + n.slice(1), n.toUpperCase()]);

const inStockWhere: Prisma.ProductWhereInput = { OR: [{ trackStock: false }, { stock: { gt: 0 } }] };
const outOfStockWhere: Prisma.ProductWhereInput = { trackStock: true, stock: { lte: 0 } };

// Category/search/featured: এগুলো দিয়ে "base" তালিকা; sidebar-এর filter option এই base থেকে হিসাব হয়
const baseListWhere = async (query: ProductListQuery): Promise<Prisma.ProductWhereInput | null> => {
    const where: Prisma.ProductWhereInput = { ...(await visibleWhere()) };
    const and: Prisma.ProductWhereInput[] = [];
    if (query.q) and.push({ OR: [{ name: { contains: query.q, mode: "insensitive" } }, { tags: { has: query.q.toLowerCase() } }] });
    if (query.featured) where.isFeatured = true;
    if (query.category) {
        // mother category দিলে তার child-এর product-ও আসে
        const category = await prisma.category.findFirst({ where: { slug: query.category, isActive: true }, select: { id: true } });
        if (!category) return null;
        const children = await prisma.category.findMany({ where: { parentId: category.id, isActive: true }, select: { id: true } });
        and.push({ categoryId: { in: [category.id, ...children.map((c) => c.id)] } });
    }
    if (and.length) where.AND = and;
    return where;
};

// Sidebar filter: দামের সীমা, stock গণনা, brand আর color (base তালিকা থেকে)
const buildFacets = async (base: Prisma.ProductWhereInput) => {
    const rows = await prisma.product.findMany({ where: base, select: { price: true, stock: true, trackStock: true, brand: true, options: true } });
    const brands = new Map<string, number>();
    const colors = new Map<string, number>();
    let min = Infinity;
    let max = 0;
    let inStock = 0;
    for (const r of rows) {
        min = Math.min(min, r.price);
        max = Math.max(max, r.price);
        if (!r.trackStock || r.stock > 0) inStock++;
        const brand = r.brand?.trim();
        if (brand) brands.set(brand, (brands.get(brand) ?? 0) + 1);
        const own = new Set(
            r.options
                .filter((o) => isColorOption(o.name))
                .flatMap((o) => o.values.map((v) => v.trim()))
                .filter(Boolean),
        );
        for (const c of own) colors.set(c, (colors.get(c) ?? 0) + 1);
    }
    const sorted = (m: Map<string, number>) => [...m].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    return {
        price: { min: rows.length ? Math.floor(min) : 0, max: rows.length ? Math.ceil(max) : 0 },
        availability: { inStock, outOfStock: rows.length - inStock },
        brands: sorted(brands),
        colors: sorted(colors),
    };
};

const EMPTY_FACETS = { price: { min: 0, max: 0 }, availability: { inStock: 0, outOfStock: 0 }, brands: [], colors: [] };

const getList = async (query: ProductListQuery) => {
    const base = await baseListWhere(query);
    if (!base) return { items: [], meta: { page: query.page, limit: query.limit, total: 0, totalPages: 0 }, facets: EMPTY_FACETS };

    // user-এর বাছাই করা filter (দাম, stock, brand, color)
    const filters: Prisma.ProductWhereInput[] = [];
    if (query.min !== undefined || query.max !== undefined)
        filters.push({ price: { ...(query.min !== undefined && { gte: query.min }), ...(query.max !== undefined && { lte: query.max }) } });
    if (query.stock) filters.push(query.stock === "in" ? inStockWhere : outOfStockWhere);
    if (query.brand?.length) filters.push({ brand: { in: query.brand } });
    if (query.color?.length) {
        filters.push({ OR: query.color.map((c) => ({ options: { some: { name: { in: COLOR_NAME_FORMS }, values: { has: c } } } })) });
    }
    const where: Prisma.ProductWhereInput = filters.length ? { AND: [base, ...filters] } : base;

    const [rows, total, toCard, facets] = await Promise.all([
        prisma.product.findMany({ where, orderBy: SORTS[query.sort], skip: (query.page - 1) * query.limit, take: query.limit, select: cardSelect }),
        prisma.product.count({ where }),
        cardMapper(),
        buildFacets(base),
    ]);
    return { items: rows.map(toCard), meta: { page: query.page, limit: query.limit, total, totalPages: Math.ceil(total / query.limit) }, facets };
};

// Homepage-এর তিনটা section
const getHomeSections = async () => {
    const where = await visibleWhere();
    const toCard = await cardMapper();
    const [bestSelling, featured, latest] = await Promise.all([
        prisma.product.findMany({ where, orderBy: SORTS["best-selling"], take: SECTION_LIMIT, select: cardSelect }),
        prisma.product.findMany({ where: { ...where, isFeatured: true }, orderBy: SORTS.latest, take: SECTION_LIMIT, select: cardSelect }),
        prisma.product.findMany({ where, orderBy: SORTS.latest, take: SECTION_LIMIT, select: cardSelect }),
    ]);
    return [
        { key: "best-selling", title: "Best Selling Products", href: "/shop?sort=best-selling", products: bestSelling.map(toCard) },
        { key: "featured", title: "Featured Products", href: "/shop?featured=true", products: featured.map(toCard) },
        { key: "latest", title: "Latest Released Products", href: "/shop", products: latest.map(toCard) },
    ].filter((s) => s.products.length > 0);
};

// Product page: buyingPrice কখনো public-এ যায় না
const getBySlug = async (slug: string) => {
    const product = await prisma.product.findFirst({
        where: { slug, ...(await visibleWhere()) },
        select: {
            id: true,
            name: true,
            slug: true,
            sku: true,
            shortDescription: true,
            description: true,
            specs: true,
            brand: true,
            tags: true,
            images: true,
            basePrice: true,
            discountPrice: true,
            price: true,
            regularPrice: true,
            stock: true,
            trackStock: true,
            minOrderQty: true,
            maxOrderQty: true,
            unit: true,
            options: true,
            rating: true,
            reviewCount: true,
            customizationMode: true,
            videoUrl: true,
            metaTitle: true,
            metaDescription: true,
            variants: true,
            updatedAt: true,
            category: { select: { id: true, name: true, slug: true, parent: { select: { id: true, name: true, slug: true } } } },
        },
    });
    if (!product) throw new ApiError(404, "Product not found");
    const variants = product.variants.filter((v) => v.isActive).map(({ buyingPrice: _buyingPrice, isActive: _isActive, ...v }) => v);
    return { ...product, variants };
};

// Product page-এর নিচে: একই category-র product, আর পাশে "More Products"
const getRelated = async (slug: string) => {
    const where = await visibleWhere();
    const product = await prisma.product.findFirst({ where: { slug, ...where }, select: { id: true, categoryId: true } });
    if (!product) throw new ApiError(404, "Product not found");
    const [sameCategory, more] = await Promise.all([
        prisma.product.findMany({ where: { ...where, categoryId: product.categoryId, id: { not: product.id } }, orderBy: SORTS["best-selling"], take: 12, select: cardSelect }),
        prisma.product.findMany({ where: { ...where, id: { not: product.id } }, orderBy: [{ isFeatured: "desc" }, { createdAt: "desc" }], take: 12, select: cardSelect }),
    ]);
    // কম থাকলে একই mother category-র অন্য child থেকে ভরাই
    let related = sameCategory;
    if (related.length < 8) {
        const category = await prisma.category.findUnique({ where: { id: product.categoryId }, select: { parentId: true } });
        const motherId = category?.parentId ?? product.categoryId;
        const family = await prisma.category.findMany({ where: { OR: [{ id: motherId }, { parentId: motherId }] }, select: { id: true } });
        const familyIds = family.map((c) => c.id).filter((id) => id !== product.categoryId);
        if (familyIds.length) {
            const extra = await prisma.product.findMany({
                where: { AND: [where, { categoryId: { in: familyIds } }, { id: { notIn: [product.id, ...related.map((r) => r.id)] } }] },
                orderBy: SORTS["best-selling"],
                take: 12 - related.length,
                select: cardSelect,
            });
            related = [...related, ...extra];
        }
    }
    const toCard = await cardMapper();
    return { related: related.map(toCard), more: more.map(toCard) };
};

const getSlugs = async () => prisma.product.findMany({ where: await visibleWhere(), select: { slug: true, updatedAt: true } });

// ---------- Meta (Facebook/Instagram) catalog feed ----------
// RSS 2.0 + Google namespace। g:id = product id, Pixel-এর content_ids-এর সাথে হুবহু এক (Dynamic Ads)।
const xml = (v: string) =>
    v
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&apos;");
const cdata = (v: string) => `<![CDATA[${v.replace(/]]>/g, "]]]]><![CDATA[>")}]]>`;
const plainText = (html: string) =>
    html
        .replace(/<[^>]+>/g, " ")
        .replace(/&nbsp;/g, " ")
        .replace(/\s+/g, " ")
        .trim();
const SITE_NAME = "bgp.com.bd";
const money = (n: number) => `${n.toFixed(2)} BDT`;

const getMetaFeed = async () => {
    const site = (env.frontendUrl || "").replace(/\/+$/, "");
    const products = await prisma.product.findMany({
        where: await visibleWhere(),
        orderBy: { createdAt: "desc" },
        select: {
            id: true,
            name: true,
            slug: true,
            shortDescription: true,
            description: true,
            metaDescription: true,
            brand: true,
            images: true,
            price: true,
            regularPrice: true,
            stock: true,
            trackStock: true,
            category: { select: { name: true, parent: { select: { name: true } } } },
        },
    });
    const items = products
        .filter((p) => p.images.length > 0)
        .map((p) => {
            const description = (p.metaDescription || p.shortDescription || plainText(p.description) || p.name).slice(0, 5000);
            const onSale = p.regularPrice != null && p.regularPrice > p.price;
            const type = [p.category.parent?.name, p.category.name].filter(Boolean).join(" > ");
            const [first, ...rest] = p.images.map((i) => jpgUrl(i.url)!);
            return [
                "<item>",
                `<g:id>${p.id}</g:id>`,
                `<g:title>${xml(p.name.slice(0, 200))}</g:title>`,
                `<g:description>${cdata(description)}</g:description>`,
                `<g:link>${xml(`${site}/product/${p.slug}`)}</g:link>`,
                `<g:image_link>${xml(first)}</g:image_link>`,
                ...rest.slice(0, 10).map((u) => `<g:additional_image_link>${xml(u)}</g:additional_image_link>`),
                `<g:availability>${!p.trackStock || p.stock > 0 ? "in stock" : "out of stock"}</g:availability>`,
                `<g:condition>new</g:condition>`,
                `<g:price>${money(onSale ? p.regularPrice! : p.price)}</g:price>`,
                ...(onSale ? [`<g:sale_price>${money(p.price)}</g:sale_price>`] : []),
                `<g:brand>${xml(p.brand || SITE_NAME)}</g:brand>`,
                ...(type ? [`<g:product_type>${xml(type)}</g:product_type>`] : []),
                ...(p.trackStock ? [`<g:quantity_to_sell_on_facebook>${Math.max(0, p.stock)}</g:quantity_to_sell_on_facebook>`] : []),
                "</item>",
            ].join("");
        });
    return [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">',
        "<channel>",
        `<title>${xml(SITE_NAME)}</title>`,
        `<link>${xml(site || "/")}</link>`,
        `<description>${xml(`${SITE_NAME} product catalog`)}</description>`,
        ...items,
        "</channel>",
        "</rss>",
    ].join("\n");
};

// ---------- Admin ----------

// Variant-এ কেনা দাম না থাকলে product-এর কেনা দাম ধরা হয়
const buyingRange = (own: number | null, variants: { buyingPrice: number | null }[]) => {
    const costs = (variants.length ? variants.map((v) => v.buyingPrice ?? own) : [own]).filter((v): v is number => v !== null);
    return { buyingMin: costs.length ? Math.min(...costs) : null, buyingMax: costs.length ? Math.max(...costs) : null };
};

const getAllForAdmin = async (query: ProductAdminListQuery) => {
    const where: Prisma.ProductWhereInput = {};
    const and: Prisma.ProductWhereInput[] = [];
    if (query.status) where.status = query.status;
    // মূল category বাছাই করলে তার sub category-র product-ও আসে
    if (query.categoryId) {
        const children = await prisma.category.findMany({ where: { parentId: query.categoryId }, select: { id: true } });
        where.categoryId = { in: [query.categoryId, ...children.map((c) => c.id)] };
    }
    if (query.stock === "out") where.AND = [{ trackStock: true }, { stock: { lte: 0 } }];
    if (query.stock === "in") and.push({ OR: [{ trackStock: false }, { stock: { gt: 0 } }] });
    // নাম, SKU, brand, tag বা category-র নাম দিয়ে খোঁজা
    if (query.q) {
        const cats = await prisma.category.findMany({ where: { name: { contains: query.q, mode: "insensitive" } }, select: { id: true } });
        const subs = cats.length ? await prisma.category.findMany({ where: { parentId: { in: cats.map((c) => c.id) } }, select: { id: true } }) : [];
        const catIds = [...cats, ...subs].map((c) => c.id);
        and.push({
            OR: [
                { name: { contains: query.q, mode: "insensitive" } },
                { sku: { contains: query.q, mode: "insensitive" } },
                { brand: { contains: query.q, mode: "insensitive" } },
                { tags: { has: query.q } },
                { tags: { has: query.q.toLowerCase() } },
                ...(catIds.length ? [{ categoryId: { in: catIds } }] : []),
            ],
        });
    }
    if (and.length) where.AND = [...((where.AND as Prisma.ProductWhereInput[] | undefined) ?? []), ...and];
    const orderBy: Prisma.ProductOrderByWithRelationInput = {
        newest: { createdAt: "desc" as const },
        oldest: { createdAt: "asc" as const },
        price_asc: { price: "asc" as const },
        price_desc: { price: "desc" as const },
        best_selling: { soldCount: "desc" as const },
        name: { name: "asc" as const },
    }[query.sort];

    const [rows, total, toCard] = await Promise.all([
        prisma.product.findMany({
            where,
            orderBy,
            skip: (query.page - 1) * query.limit,
            take: query.limit,
            select: {
                ...cardSelect,
                sku: true,
                status: true,
                stock: true,
                trackStock: true,
                lowStockAlert: true,
                isFeatured: true,
                isBestSelling: true,
                buyingPrice: true,
                variants: { select: { id: true, buyingPrice: true } },
                category: { select: { name: true, parentId: true } },
                updatedAt: true,
            },
        }),
        prisma.product.count({ where }),
        cardMapper(),
    ]);
    return {
        items: rows.map(({ variants, buyingPrice, ...row }) => ({
            ...row,
            ...toCard(row),
            ...buyingRange(buyingPrice, variants),
            category: { name: row.category.name },
            images: undefined,
            options: undefined,
            variantCount: variants.length,
        })),
        meta: { page: query.page, limit: query.limit, total, totalPages: Math.ceil(total / query.limit) },
    };
};

const getByIdForAdmin = async (id: string) => {
    const product = await prisma.product.findUnique({ where: { id }, include: { category: { select: { id: true, name: true } } } });
    if (!product) throw new ApiError(404, "Product not found");
    return product;
};

const uniqueSlug = async (source: string, excludeId?: string) => {
    const base = slugify(source);
    if (!base) throw new ApiError(400, "Invalid slug");
    let slug = base;
    for (let i = 2; ; i++) {
        const taken = await prisma.product.findFirst({ where: { slug, ...(excludeId ? { id: { not: excludeId } } : {}) }, select: { id: true } });
        if (!taken) return slug;
        slug = `${base}-${i}`;
    }
};

const assertCategory = async (categoryId: string) => {
    const found = await prisma.category.count({ where: { id: categoryId } });
    if (!found) throw new ApiError(404, "Category not found");
};

// অন্য কোনো product একই SKU ব্যবহার করছে কিনা
const assertSkusFree = async (skus: (string | null | undefined)[], excludeId?: string) => {
    const list = skus.filter((s): s is string => Boolean(s));
    if (!list.length) return;
    const taken = await prisma.product.findFirst({
        where: {
            ...(excludeId ? { id: { not: excludeId } } : {}),
            OR: [{ sku: { in: list } }, { variants: { some: { sku: { in: list } } } }],
        },
        select: { name: true },
    });
    if (taken) throw new ApiError(409, `This SKU is already used by "${taken.name}"`);
};

type ImageRow = { url: string; publicId: string; alt: string };

// images[] ref অনুযায়ী gallery বানাই: আগের ছবি রাখি, নতুন ফাইল upload করি
const buildGallery = async (refs: ProductCreateInput["images"], files: Express.Multer.File[], existing: ImageRow[]) => {
    const uploaded = new Map<number, ImageRow>();
    const gallery: ImageRow[] = [];
    const refToPublicId = new Map<string, string>();

    for (const item of refs ?? []) {
        if (item.ref.startsWith("existing:")) {
            const publicId = item.ref.slice("existing:".length);
            const found = existing.find((img) => img.publicId === publicId);
            if (!found) throw new ApiError(400, "An image was not found. Please reload and try again");
            gallery.push({ ...found, alt: item.alt ?? found.alt });
            refToPublicId.set(item.ref, publicId);
        } else {
            const index = Number(item.ref.slice("new:".length));
            const file = files[index];
            if (!file) throw new ApiError(400, "An uploaded image is missing");
            if (!uploaded.has(index)) {
                // upload width/height-ও দেয়, কিন্তু ProductImage-এ শুধু url, publicId, alt থাকে
                const { url, publicId } = await fileUploader.uploadImage(file, { folder: "products", maxWidth: IMAGE_WIDTH });
                uploaded.set(index, { url, publicId, alt: "" });
            }
            const row = { ...uploaded.get(index)!, alt: item.alt ?? "" };
            gallery.push(row);
            refToPublicId.set(item.ref, row.publicId);
        }
    }
    const newPublicIds = [...uploaded.values()].map((u) => u.publicId);
    return { gallery, refToPublicId, newPublicIds };
};

type VariantInput = NonNullable<ProductCreateInput["variants"]>[number];
type ExistingVariant = { id: string };

const buildVariants = (variants: VariantInput[], refToPublicId: Map<string, string>, existing: ExistingVariant[]) =>
    variants.map(({ imageRef, id, ...v }) => ({
        ...v,
        // আগের id থাকলে রাখি, যাতে cart/order-এর variant ঠিক থাকে
        id: id && existing.some((e) => e.id === id) ? id : crypto.randomUUID(),
        sku: v.sku ?? null,
        buyingPrice: v.buyingPrice ?? null,
        discountPrice: v.discountPrice ?? null,
        imageId: imageRef ? (refToPublicId.get(imageRef) ?? null) : null,
    }));

const effective = (p: { basePrice: number; discountPrice?: number | null }) => p.discountPrice ?? p.basePrice;

// card/sort-এর দাম আর মোট stock
const computeTotals = (
    product: { basePrice: number; discountPrice?: number | null; stock?: number },
    variants: { basePrice: number; discountPrice: number | null; stock: number; isActive: boolean }[],
) => {
    const active = variants.filter((v) => v.isActive);
    if (!active.length) {
        const price = effective(product);
        return { price, regularPrice: price < product.basePrice ? product.basePrice : null, stock: product.stock ?? 0 };
    }
    const cheapest = active.reduce((min, v) => (effective(v) < effective(min) ? v : min));
    const price = effective(cheapest);
    return { price, regularPrice: price < cheapest.basePrice ? cheapest.basePrice : null, stock: active.reduce((sum, v) => sum + v.stock, 0) };
};

const productTags = (slug: string, extra: string[] = []) => ["products", `product-${slug}`, ...extra];

const create = async (payload: ProductCreateInput, files: Express.Multer.File[] = []) => {
    await assertCategory(payload.categoryId);
    await assertSkusFree([payload.sku, ...(payload.variants ?? []).map((v) => v.sku)]);
    const slug = await uniqueSlug(payload.slug || payload.name);

    const { gallery, refToPublicId, newPublicIds } = await buildGallery(payload.images, files, []);
    try {
        const variants = buildVariants(payload.variants ?? [], refToPublicId, []);
        const { images: _images, variants: _variants, slug: _slug, description, ...rest } = payload;
        const product = await prisma.product.create({
            data: {
                ...rest,
                slug,
                description: cleanHtml(description ?? ""),
                images: gallery,
                variants,
                options: payload.options ?? [],
                ...computeTotals(payload, variants),
            },
        });
        await revalidateFrontend(productTags(product.slug));
        return product;
    } catch (error) {
        // DB-তে না উঠলে নতুন ছবিগুলো মুছে দিই
        await Promise.allSettled(newPublicIds.map((id) => fileUploader.deleteImage(id)));
        throw error;
    }
};

const update = async (id: string, payload: ProductUpdateInput, files: Express.Multer.File[] = []) => {
    const existing = await prisma.product.findUnique({ where: { id } });
    if (!existing) throw new ApiError(404, "Product not found");
    if (payload.categoryId) await assertCategory(payload.categoryId);

    const basePrice = payload.basePrice ?? existing.basePrice;
    const discountPrice = payload.discountPrice !== undefined ? payload.discountPrice : existing.discountPrice;
    if (discountPrice != null && discountPrice >= basePrice) throw new ApiError(400, "Discounted price must be lower than base price");

    const variantsInput = payload.variants;
    await assertSkusFree([payload.sku, ...(variantsInput ?? []).map((v) => v.sku)], id);

    const { images: imageRefs, variants: _variants, slug, description, ...rest } = payload;
    const data: Prisma.ProductUpdateInput = { ...rest };
    if (slug !== undefined) data.slug = await uniqueSlug(slug || payload.name || existing.name, id);
    if (description !== undefined) data.description = cleanHtml(description);

    let removed: string[] = [];
    let newPublicIds: string[] = [];
    let refToPublicId = new Map(existing.images.map((img) => [`existing:${img.publicId}`, img.publicId]));
    if (imageRefs !== undefined) {
        const built = await buildGallery(imageRefs, files, existing.images);
        data.images = built.gallery;
        refToPublicId = built.refToPublicId;
        newPublicIds = built.newPublicIds;
        const kept = new Set(built.gallery.map((g) => g.publicId));
        removed = existing.images.filter((img) => !kept.has(img.publicId)).map((img) => img.publicId);
    }

    try {
        const variants = variantsInput !== undefined ? buildVariants(variantsInput, refToPublicId, existing.variants) : existing.variants;
        if (variantsInput !== undefined) data.variants = { set: variants };
        if (payload.options !== undefined) data.options = { set: payload.options };
        Object.assign(data, computeTotals({ basePrice, discountPrice, stock: payload.stock ?? existing.stock }, variants));

        const product = await prisma.product.update({ where: { id }, data });
        await Promise.allSettled([
            ...removed.map((publicId) => fileUploader.deleteImage(publicId)),
            revalidateFrontend(productTags(existing.slug, product.slug !== existing.slug ? [`product-${product.slug}`] : [])),
        ]);
        return product;
    } catch (error) {
        await Promise.allSettled(newPublicIds.map((publicId) => fileUploader.deleteImage(publicId)));
        throw error;
    }
};

const setStatus = async (id: string, status: ProductStatus) => {
    const existing = await prisma.product.findUnique({ where: { id }, select: { slug: true } });
    if (!existing) throw new ApiError(404, "Product not found");
    const product = await prisma.product.update({ where: { id }, data: { status }, select: { id: true, status: true } });
    await revalidateFrontend(productTags(existing.slug));
    return product;
};

const remove = async (id: string) => {
    const existing = await prisma.product.findUnique({ where: { id }, select: { slug: true, images: true } });
    if (!existing) throw new ApiError(404, "Product not found");
    // order-এ নাম, দাম, ছবির copy থাকে, তাই product মুছলেও order ঠিক থাকে
    await prisma.$transaction([
        prisma.review.deleteMany({ where: { productId: id } }),
        prisma.wishlistItem.deleteMany({ where: { productId: id } }),
        prisma.product.delete({ where: { id } }),
    ]);
    await Promise.allSettled([...existing.images.map((img) => fileUploader.deleteImage(img.publicId)), revalidateFrontend(productTags(existing.slug))]);
    return null;
};

export const productService = { getList, getHomeSections, getBySlug, getRelated, getSlugs, getMetaFeed, getAllForAdmin, getByIdForAdmin, create, update, setStatus, remove };
