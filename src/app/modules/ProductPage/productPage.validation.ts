import { z } from "zod";

export const SECTION_ICONS = ["truck", "undo", "shield", "info", "gift", "star", "help", "ruler", "card"] as const;

const section = z.object({
    key: z.string().uuid().optional(),
    title: z.string({ error: "Title is required" }).trim().min(2, "Title is too short").max(60),
    icon: z.enum(SECTION_ICONS).default("info"),
    content: z.string().max(100_000, "Content is too long"),
    isActive: z.boolean().default(true),
});

const objectId = z.string().regex(/^[a-f\d]{24}$/i, "Invalid id");

const label = z.string().trim().min(1, "Label is required").max(60);

const customization = z.object({
    categoryIds: z.array(objectId).max(200),
    imageEnabled: z.boolean(),
    imageLabel: label,
    imageMax: z.number().int().min(1).max(5),
    imageRequired: z.boolean(),
    textEnabled: z.boolean(),
    textLabel: label,
    textRequired: z.boolean(),
    designEnabled: z.boolean(),
    designLabel: label,
    designRequired: z.boolean(),
    designOptions: z.array(z.string().trim().min(1).max(150)).max(10),
});

const update = z.object({
    sections: z.array(section).max(10, "Up to 10 sections"),
    // https://m.me/<page>
    messengerUrl: z
        .string()
        .trim()
        .max(200)
        .refine((v) => v === "" || /^https:\/\/(m\.me|www\.messenger\.com|messenger\.com)\/[\w.-]+\/?$/i.test(v), "Use a link like https://m.me/yourpage")
        .transform((v) => v || null)
        .nullable(),
    // 8801XXXXXXXXX (country code সহ, + ছাড়া)
    whatsappNumber: z
        .string()
        .trim()
        .transform((v) => v.replace(/[\s+-]/g, ""))
        .refine((v) => v === "" || /^\d{10,15}$/.test(v), "Use the number with country code, like 8801XXXXXXXXX")
        .transform((v) => v || null)
        .nullable(),
    showShare: z.boolean(),
    showReviews: z.boolean(),
    floatingContact: z.boolean().default(true),
    customization: customization.refine((c) => !c.designEnabled || c.designOptions.length > 0, { path: ["designOptions"], message: "Add at least one Design option" }),
});

export const productPageValidation = { update };

export type ProductPageUpdateInput = z.infer<typeof update>;
