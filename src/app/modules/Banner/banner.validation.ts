import { z } from "zod";

const objectId = z.string().regex(/^[a-f\d]{24}$/i, "Invalid id");

export const BANNER_TYPES = ["HERO", "POST_CARD"] as const;

// "/category/mug", "/", বা https://... ; ফাঁকা/null = link নেই
const href = z
    .string()
    .trim()
    .max(300)
    .refine((v) => v === "" || v.startsWith("/") || /^https?:\/\//i.test(v), "Link must start with / or http(s)://")
    .transform((v) => v || null)
    .nullable()
    .optional();

const base = {
    title: z.string({ error: "Title is required" }).trim().min(2, "Title is too short").max(100),
    href,
    isActive: z.boolean().optional(),
    order: z.number().int().min(0).max(9999).optional(),
};

const create = z.object({ ...base, type: z.enum(BANNER_TYPES, { error: "Invalid banner type" }) });
const update = z.object(base).partial();
const listQuery = z.object({ type: z.enum(BANNER_TYPES).optional() });
const idParam = z.object({ id: objectId });
const reorder = z.object({ ids: z.array(objectId).min(1).max(100) });

export const bannerValidation = { create, update, listQuery, idParam, reorder };

export type BannerCreateInput = z.infer<typeof create>;
export type BannerUpdateInput = z.infer<typeof update>;
