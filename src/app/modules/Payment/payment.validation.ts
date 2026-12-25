import { z } from "zod";

const secret = z
    .string()
    .trim()
    .max(4000)
    .optional()
    .transform((v) => v || undefined);
const plain = (max: number) =>
    z
        .string()
        .trim()
        .max(max)
        .nullish()
        .transform((v) => v || null);
const url = z
    .union([z.literal(""), z.url("Enter a full URL starting with https://").max(300)])
    .nullish()
    .transform((v) => (v ? v.replace(/\/+$/, "") : null));

const settings = z.object({
    bkashEnabled: z.boolean(),
    bkashSandbox: z.boolean(),
    bkashBaseUrl: url,
    bkashAppKey: secret,
    bkashAppSecret: secret,
    bkashUsername: secret,
    bkashPassword: secret,
    nagadEnabled: z.boolean(),
    nagadSandbox: z.boolean(),
    nagadBaseUrl: url,
    nagadMerchantId: plain(40),
    nagadMerchantNumber: plain(20),
    nagadPublicKey: secret,
    nagadPrivateKey: secret,
    unpaidTimeoutMinutes: z.number().int().min(10, "At least 10 minutes").max(1440, "At most 24 hours"),
});

const start = z.object({
    orderNumber: z.string().trim().toUpperCase().min(4).max(30),
    phone: z
        .string()
        .trim()
        .transform((v) => {
            const d = v.replace(/\D/g, "");
            return d.startsWith("880") ? `0${d.slice(3)}` : d;
        })
        .refine((v) => /^01[3-9]\d{8}$/.test(v), "Invalid mobile number")
        // Track page-এ শুধু order number দিয়ে খুঁজলে মোবাইল থাকে না; টাকা তো ঐ order-এর নামেই যায়
        .optional(),
});

const refund = z.object({
    amount: z.number().positive().max(10_000_000).optional(),
    reason: z.string().trim().min(3, "Please write the reason").max(120),
});

const idParam = z.object({ id: z.string().regex(/^[a-f\d]{24}$/i, "Invalid id") });

export const paymentValidation = { settings, start, refund, idParam };
export type PaymentSettingsInput = z.infer<typeof settings>;
export type PaymentStartInput = z.infer<typeof start>;
export type PaymentRefundInput = z.infer<typeof refund>;
