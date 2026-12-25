import { z } from "zod";

const secret = z
    .string()
    .trim()
    .max(2000)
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

export const PROVIDERS = ["STEADFAST", "PATHAO", "REDX", "PAPERFLY", "CARRYBEE", "OTHER"] as const;
export const API_PROVIDERS = ["STEADFAST", "PATHAO", "REDX", "PAPERFLY", "CARRYBEE"] as const;

const settings = z.object({
    defaultProvider: z.enum(PROVIDERS).nullable(),
    steadfastEnabled: z.boolean(),
    steadfastBaseUrl: url,
    steadfastApiKey: secret,
    steadfastSecretKey: secret,
    pathaoEnabled: z.boolean(),
    pathaoSandbox: z.boolean(),
    pathaoBaseUrl: url,
    pathaoClientId: secret,
    pathaoClientSecret: secret,
    pathaoUsername: secret,
    pathaoPassword: secret,
    pathaoStoreId: plain(30),
    pathaoItemWeight: z.number().min(0.1).max(30),
    redxEnabled: z.boolean(),
    redxSandbox: z.boolean(),
    redxBaseUrl: url,
    redxApiToken: secret,
    paperflyEnabled: z.boolean(),
    paperflyBaseUrl: url,
    paperflyUsername: secret,
    paperflyPassword: secret,
    paperflyApiKey: secret,
    paperflyStoreName: plain(80),
    carrybeeEnabled: z.boolean(),
    carrybeeSandbox: z.boolean(),
    carrybeeBaseUrl: url,
    carrybeeClientId: secret,
    carrybeeClientSecret: secret,
    carrybeeClientContext: secret,
    carrybeeStoreId: plain(40),
    autoDeliver: z.boolean().optional(),
    autoReturn: z.boolean().optional(),
    autoPayout: z.boolean().optional(),
    pathaoWebhookSecret: plain(120).optional(),
    manualCouriers: z
        .array(
            z.object({
                name: z.string().trim().min(2, "Courier name is too short").max(40),
                trackingUrl: z
                    .union([z.literal(""), z.url("Tracking link must be a full URL").max(300)])
                    .nullish()
                    .transform((v) => v || null),
            }),
        )
        .max(30),
});

const send = z
    .object({
        provider: z.enum(PROVIDERS),
        // টাকা তুলবে কত (না দিলে: paid হলে 0, নাহলে মোট)
        codAmount: z.number().min(0).max(10_000_000).optional(),
        note: z.string().trim().max(200).optional(),
        weight: z.number().min(0.1).max(30).optional(),
        redxAreaId: z.number().int().positive().optional(),
        redxAreaName: z.string().trim().max(120).optional(),
        manual: z
            .object({
                name: z.string().trim().min(2).max(40),
                trackingCode: z.string().trim().min(2, "Enter the tracking code").max(80),
                trackingUrl: z
                    .union([z.literal(""), z.url().max(300)])
                    .nullish()
                    .transform((v) => v || null),
            })
            .optional(),
    })
    .superRefine((v, ctx) => {
        if (v.provider === "OTHER" && !v.manual) ctx.addIssue({ code: "custom", path: ["manual"], message: "Enter the courier name and tracking code" });
        if (v.provider === "REDX" && (!v.redxAreaId || !v.redxAreaName)) ctx.addIssue({ code: "custom", path: ["redxAreaId"], message: "Choose the delivery area for RedX" });
    });

const money = z.number().min(0).max(10_000_000);
const dateish = z.coerce.date();

// Admin নিজে courier-এর তথ্য বসানো/বদলানো
const shipmentUpdate = z.object({
    status: z.string().trim().min(2).max(60).optional(),
    message: z.string().trim().max(300).nullish(),
    trackingCode: z.string().trim().max(80).nullish(),
    trackingUrl: z.union([z.literal(""), z.url().max(300)]).nullish(),
    deliveryFee: money.nullish(),
    collectedAmount: money.nullish(),
    payoutStatus: z.enum(["PENDING", "PAID", "NONE"]).nullish(),
    payoutAmount: money.nullish(),
    payoutRef: z.string().trim().max(80).nullish(),
    payoutAt: dateish.nullish(),
    autoSync: z.boolean().optional(),
    // order-এর status-ও সাথে বদলানো (Delivered / Returned)
    orderStatus: z.enum(["DELIVERED", "RETURNED"]).optional(),
    note: z.string().trim().max(200).optional(),
});

// একসাথে অনেক order-এর courier payment পেয়েছি
const payoutMark = z.object({
    ids: z.array(z.string().regex(/^[a-f\d]{24}$/i)).min(1).max(500),
    payoutRef: z.string().trim().max(80).optional(),
    payoutAt: dateish.optional(),
});

const payoutQuery = z.object({
    provider: z.enum(PROVIDERS).optional(),
    payout: z.enum(["PENDING", "PAID"]).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(200).default(50),
});

const webhookParam = z.object({ provider: z.enum(API_PROVIDERS), token: z.string().min(10).max(100) });

const areaQuery = z.object({ district: z.string().trim().min(2).max(40) });
const idParam = z.object({ id: z.string().regex(/^[a-f\d]{24}$/i, "Invalid id") });
const providerParam = z.object({ provider: z.enum(API_PROVIDERS) });

export const courierValidation = { settings, send, areaQuery, idParam, providerParam, shipmentUpdate, payoutMark, payoutQuery, webhookParam };
export type ShipmentUpdateInput = z.infer<typeof shipmentUpdate>;
export type PayoutQuery = z.infer<typeof payoutQuery>;
export type CourierSettingsInput = z.infer<typeof settings>;
export type CourierSendInput = z.infer<typeof send>;
export type ApiProvider = (typeof API_PROVIDERS)[number];
