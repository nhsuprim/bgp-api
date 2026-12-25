import { z } from "zod";

const objectId = z.string().regex(/^[a-f\d]{24}$/i, "Invalid id");

const create = z.object({
    productId: objectId,
    rating: z.number({ error: "Please choose a rating" }).int().min(1, "Please choose a rating").max(5),
    comment: z.string({ error: "Please write your review" }).trim().min(5, "Review is too short").max(1500, "Review is too long"),
});

const adminListQuery = z.object({
    status: z.enum(["pending", "approved"]).optional(),
    page: z.coerce.number().int().min(1).max(1000).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
});

const publicListQuery = z.object({
    page: z.coerce.number().int().min(1).max(1000).default(1),
    limit: z.coerce.number().int().min(1).max(20).default(10),
});

const approveBody = z.object({ isApproved: z.boolean() });
const idParam = z.object({ id: objectId });
const productParam = z.object({ productId: objectId });

export const reviewValidation = { create, adminListQuery, publicListQuery, approveBody, idParam, productParam };

export type ReviewCreateInput = z.infer<typeof create>;
export type ReviewAdminListQuery = z.infer<typeof adminListQuery>;
export type ReviewPublicListQuery = z.infer<typeof publicListQuery>;
