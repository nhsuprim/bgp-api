import { z } from "zod";

const objectId = z.string().regex(/^[a-f\d]{24}$/i, "Invalid id");

const base = {
    name: z.string({ error: "Name is required" }).trim().min(2, "Name is too short").max(60),
    slug: z.string().trim().max(80).optional(),
    // null = mother category
    parentId: objectId.nullable().optional(),
    order: z.number().int().min(0).max(9999).optional(),
    isActive: z.boolean().optional(),
    showInHeader: z.boolean().optional(),
    isFeatured: z.boolean().optional(),
};

const create = z.object(base);
const update = z.object({ ...base, removeImage: z.boolean().optional() }).partial();

const searchQuery = z.object({
    q: z.string().trim().min(1, "Search text is required").max(60),
    limit: z.coerce.number().int().min(1).max(20).default(6),
});

const slugParam = z.object({ slug: z.string().trim().min(1).max(100) });

export const categoryValidation = { create, update, searchQuery, slugParam };

export type CategoryCreateInput = z.infer<typeof create>;
export type CategoryUpdateInput = z.infer<typeof update>;
