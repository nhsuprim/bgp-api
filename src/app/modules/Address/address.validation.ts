import { z } from "zod";
import { BD_PHONE_REGEX, normalizePhone } from "../../utils/phone";

const base = {
    label: z.string().trim().max(30, "Label is too long").nullable().optional(),
    name: z.string({ error: "Name is required" }).trim().min(2, "Name is too short").max(60),
    phone: z
        .string({ error: "Mobile number is required" })
        .trim()
        .transform(normalizePhone)
        .refine((v) => BD_PHONE_REGEX.test(v), "Enter a valid mobile number (01XXXXXXXXX)"),
    district: z.string().trim().max(60).nullable().optional(),
    area: z.string().trim().max(60).nullable().optional(),
    addressLine: z.string({ error: "Address is required" }).trim().min(5, "Address is too short").max(250),
    isDefault: z.boolean().optional(),
};

const create = z.object(base);
const update = z.object(base).partial();

export const addressValidation = { create, update };

export type AddressCreateInput = z.infer<typeof create>;
export type AddressUpdateInput = z.infer<typeof update>;
