import { z } from "zod";

const objectId = z.string().regex(/^[a-f\d]{24}$/i, "Invalid id");

// এগুলো site-এর নিজের route, page slug হতে পারবে না
export const RESERVED_SLUGS = [
    "admin",
    "login",
    "signin",
    "register",
    "verify-otp",
    "forgot-password",
    "dashboard",
    "account",
    "category",
    "categories",
    "product",
    "products",
    "cart",
    "checkout",
    "search",
    "api",
    "uploads",
    "track-order",
    "blog",
    "support",
    "recent-work",
    "clients",
    "shop",
    "order-success",
    "faq",
    "site-map",
    "sitemap",
    "support-blog",
    "my-account",
    "sitemap.xml",
    "robots.txt",
    "favicon.ico",
];

const slug = z
    .string({ error: "Slug is required" })
    .trim()
    .toLowerCase()
    .min(2, "Slug is too short")
    .max(80)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug can only have letters, numbers and dashes")
    .refine((v) => !RESERVED_SLUGS.includes(v), "This slug is used by the site. Please choose another");

const base = {
    title: z.string({ error: "Title is required" }).trim().min(2, "Title is too short").max(120),
    slug,
    content: z.string().max(200_000, "Content is too long"),
    metaTitle: z.string().trim().max(70).optional(),
    metaDescription: z.string().trim().max(160).optional(),
    isPublished: z.boolean().optional(),
};

const create = z.object(base);
const update = z.object(base).partial();
const idParam = z.object({ id: objectId });
const slugParam = z.object({ slug: z.string().trim().toLowerCase().min(1).max(80) });

export const pageValidation = { create, update, idParam, slugParam };

export type PageCreateInput = z.infer<typeof create>;
export type PageUpdateInput = z.infer<typeof update>;
