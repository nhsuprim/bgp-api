import { z } from "zod";
import { BD_PHONE_REGEX, normalizePhone } from "../../utils/phone";
import { STAFF_ASSIGNABLE } from "../../utils/permissions";

const objectId = z.string().regex(/^[a-f\d]{24}$/i, "Invalid id");
const password = z.string({ error: "Password is required" }).min(8, "Password must be at least 8 characters").max(64, "Password is too long");
const name = z.string({ error: "Name is required" }).trim().min(2, "Name is too short").max(60, "Name is too long");
const phone = z
    .string()
    .trim()
    .transform(normalizePhone)
    .refine((v) => BD_PHONE_REGEX.test(v), "Enter a valid mobile number (01XXXXXXXXX)");

const permissions = z
    .array(z.enum(STAFF_ASSIGNABLE as [string, ...string[]]))
    .min(1, "Pick at least one permission")
    .transform((list) => [...new Set(list)]);

const role = z.object({
    name: z.string({ error: "Role name is required" }).trim().min(2, "Role name is too short").max(40, "Role name is too long"),
    description: z.string().trim().max(200).nullish(),
    permissions,
});

const createStaff = z.object({
    name,
    email: z.string({ error: "Email is required" }).trim().toLowerCase().pipe(z.email("Enter a valid email")),
    phone: phone.nullish().or(z.literal("").transform(() => null)),
    password,
    staffRoleId: objectId,
});

const updateStaff = z.object({
    name: name.optional(),
    phone: phone.nullish().or(z.literal("").transform(() => null)),
    staffRoleId: objectId.optional(),
    status: z.enum(["ACTIVE", "BLOCKED"]).optional(),
});

const setPassword = z.object({ password });

const idParam = z.object({ id: objectId });

export const staffValidation = { role, createStaff, updateStaff, setPassword, idParam };
export type RoleInput = z.infer<typeof role>;
export type CreateStaffInput = z.infer<typeof createStaff>;
export type UpdateStaffInput = z.infer<typeof updateStaff>;
