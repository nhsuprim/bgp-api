import { z } from "zod";
import { BD_PHONE_REGEX, normalizePhone } from "../../utils/phone";

const updateProfile = z.object({
    name: z.string().trim().min(2, "Name is too short").max(60, "Name is too long").optional(),
    phone: z
        .string()
        .trim()
        .transform(normalizePhone)
        .refine((v) => BD_PHONE_REGEX.test(v), "Enter a valid mobile number (01XXXXXXXXX)")
        .optional(),
});

const changePassword = z
    .object({
        currentPassword: z.string().optional(),
        newPassword: z.string({ error: "New password is required" }).min(8, "Password must be at least 8 characters").max(64, "Password is too long"),
    })
    .refine((v) => v.currentPassword !== v.newPassword, {
        message: "New password must be different",
        path: ["newPassword"],
    });

// password থাকলে password, Google-only account হলে confirmText = "DELETE"
const deleteAccount = z.object({
    password: z.string().optional(),
    confirmText: z.string().optional(),
});

export const customerValidation = { updateProfile, changePassword, deleteAccount };

export type UpdateProfileInput = z.infer<typeof updateProfile>;
export type ChangePasswordInput = z.infer<typeof changePassword>;
export type DeleteAccountInput = z.infer<typeof deleteAccount>;
