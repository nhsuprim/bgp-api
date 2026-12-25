import crypto from "crypto";
import { prisma } from "../../shared/prisma";
import { env } from "../../config/env";
import { ApiError } from "../../helpers/ApiError";
import { decryptSecret, isSecretsKeySet, nextSecret, secretState } from "../../utils/secretBox";
import { revalidateFrontend } from "../../utils/revalidateFrontend";
import { IntegrationInput, OrderEmailInput, OrderSmsInput } from "./integration.validation";
import { EMAIL_DEFAULTS } from "../Order/email.defaults";
import { SMS_PROVIDERS, type SmsProvider } from "../../utils/smsProviders";

const KEY = "main";
const SECRET_KEYS = ["smsApiKey", "smtpPass", "metaCapiToken", "fbPageToken"] as const;

const getRow = async () => (await prisma.integrationSetting.findUnique({ where: { key: KEY } })) ?? prisma.integrationSetting.create({ data: { key: KEY } });

// SMS/Email/Google-এর আসল config: admin-এ বসানো থাকলে সেটা, নাহলে .env (পুরনো setup চালু থাকে)
let cache: { at: number; value: Awaited<ReturnType<typeof build>> } | null = null;
const build = async () => {
    const r = await getRow();
    const provider = (SMS_PROVIDERS as readonly string[]).includes(r.smsProvider) ? (r.smsProvider as SmsProvider) : "console";
    const fromDbSms = provider !== "console" && (provider !== "http" || Boolean(r.smsUrlTemplate));
    return {
        sms: fromDbSms
            ? { provider, urlTemplate: r.smsUrlTemplate ?? "", apiKey: decryptSecret(r.smsApiKey), senderId: r.smsSenderId ?? "" }
            : provider === "console" && env.sms.provider === "http"
              ? { ...env.sms, provider: "http" as SmsProvider }
              : { provider: "console" as SmsProvider, urlTemplate: "", apiKey: "", senderId: "" },
        smtp: r.smtpHost
            ? { host: r.smtpHost, port: r.smtpPort ?? 465, secure: r.smtpSecure, user: r.smtpUser ?? "", pass: decryptSecret(r.smtpPass), from: r.mailFrom ?? env.smtp.from }
            : env.smtp,
        googleClientId: r.googleClientId || env.googleClientId,
        meta: { pixelId: r.metaPixelId, token: decryptSecret(r.metaCapiToken), testCode: r.metaTestEventCode },
        facebook: { pageId: r.fbPageId, token: decryptSecret(r.fbPageToken), positiveOnly: r.fbReviewsPositiveOnly },
    };
};
export const integrationConfig = async () => {
    if (cache && Date.now() - cache.at < 30_000) return cache.value;
    cache = { at: Date.now(), value: await build() };
    return cache.value;
};

// Browser-এ যা লাগে (secret ছাড়া)
const getPublic = async () => {
    const r = await getRow();
    return { googleClientId: r.googleClientId || env.googleClientId || null, ga4Id: r.ga4Id, gtmId: r.gtmId, metaPixelId: r.metaPixelId, tawkId: r.tawkId ?? null };
};

const getForAdmin = async () => {
    const r = await getRow();
    return {
        ...secretState(r, SECRET_KEYS),
        secretsKeySet: isSecretsKeySet(),
        envFallback: { sms: env.sms.provider === "http", smtp: Boolean(env.smtp.host), google: Boolean(env.googleClientId) },
    };
};

const update = async (p: IntegrationInput) => {
    const current = await getRow();
    if (SECRET_KEYS.some((k) => p[k]) && !isSecretsKeySet()) throw new ApiError(400, "Set SECRETS_KEY in the server .env first, then save the credentials");
    const data = { ...p, ...Object.fromEntries(SECRET_KEYS.map((k) => [k, nextSecret(p[k], current[k])])) };
    const changed = (Object.keys(data) as (keyof typeof data)[]).filter((k) =>
        (SECRET_KEYS as readonly string[]).includes(k) ? Boolean(p[k as (typeof SECRET_KEYS)[number]]) : data[k] !== current[k as keyof typeof current],
    );
    await prisma.integrationSetting.update({ where: { key: KEY }, data });
    cache = null;
    await revalidateFrontend(["integrations"]);
    return { settings: await getForAdmin(), changed: changed as string[] };
};

const sha = (v: string) => crypto.createHash("sha256").update(v.trim().toLowerCase()).digest("hex");

// Meta Conversions API: server থেকে Purchase (browser-এর সাথে একই event_id, তাই দুবার গোনা হয় না)
const sendMetaPurchase = async (order: {
    orderNumber: string;
    total: number;
    items: { productId: string; quantity: number; price: number }[];
    customer: { phone: string; email: string | null; name: string; district: string };
    userId?: string | null;
    ip: string | null;
    userAgent?: string | null;
    fbp?: string | null;
    fbc?: string | null;
}) => {
    const cfg = (await integrationConfig()).meta;
    if (!cfg.pixelId || !cfg.token) return;
    const [first, ...rest] = order.customer.name.trim().split(/\s+/);
    const body = {
        data: [
            {
                event_name: "Purchase",
                event_time: Math.floor(Date.now() / 1000),
                event_id: `purchase_${order.orderNumber}`,
                action_source: "website",
                event_source_url: `${env.frontendUrl}/checkout`,
                user_data: {
                    ph: [sha(`88${order.customer.phone}`)],
                    ...(order.customer.email && { em: [sha(order.customer.email)] }),
                    fn: [sha(first ?? "")],
                    ...(rest.length && { ln: [sha(rest.join(" "))] }),
                    ct: [sha(order.customer.district.replace(/\s+/g, ""))],
                    country: [sha("bd")],
                    ...(order.userId && { external_id: [sha(order.userId)] }),
                    ...(order.ip && { client_ip_address: order.ip }),
                    ...(order.userAgent && { client_user_agent: order.userAgent }),
                    ...(order.fbp && { fbp: order.fbp }),
                    ...(order.fbc && { fbc: order.fbc }),
                },
                custom_data: {
                    currency: "BDT",
                    value: order.total,
                    content_type: "product",
                    content_ids: [...new Set(order.items.map((i) => i.productId))],
                    contents: order.items.map((i) => ({ id: i.productId, quantity: i.quantity, item_price: i.price })),
                    num_items: order.items.reduce((s, i) => s + i.quantity, 0),
                    order_id: order.orderNumber,
                },
            },
        ],
        ...(cfg.testCode && { test_event_code: cfg.testCode }),
    };
    try {
        const res = await fetch(`https://graph.facebook.com/v26.0/${cfg.pixelId}/events?access_token=${encodeURIComponent(cfg.token)}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(5000),
        });
        if (!res.ok) console.warn(`Meta CAPI: HTTP ${res.status}`);
    } catch (error) {
        console.warn("Meta CAPI failed:", error instanceof Error ? error.message : error);
    }
};

// Order-এর অটো SMS-এর setting
const pickOrderSms = (r: Awaited<ReturnType<typeof getRow>>) => ({
    smsOnPlaced: r.smsOnPlaced,
    smsPlacedText: r.smsPlacedText,
    smsOnConfirmed: r.smsOnConfirmed,
    smsConfirmedText: r.smsConfirmedText,
    smsOnDelivered: r.smsOnDelivered,
    smsDeliveredText: r.smsDeliveredText,
    smsProvider: r.smsProvider,
});
const getOrderSms = async () => pickOrderSms(await getRow());
const updateOrderSms = async (p: OrderSmsInput) => {
    await getRow();
    return pickOrderSms(await prisma.integrationSetting.update({ where: { key: KEY }, data: p }));
};

// Order-এর অটো Email-এর setting (Prisma default-এর "\\n" আসল নতুন লাইন)
const nl = (v: string) => v.replace(/\\n/g, "\n");
const pickOrderEmail = (r: Awaited<ReturnType<typeof getRow>>) => {
    // পুরনো database-এ field না থাকলে default
    const v = { ...EMAIL_DEFAULTS, ...Object.fromEntries(Object.entries(r).filter(([, x]) => x !== undefined && x !== null)) } as typeof EMAIL_DEFAULTS;
    return {
        emailOnPlaced: v.emailOnPlaced,
        emailPlacedSubject: v.emailPlacedSubject,
        emailPlacedBody: nl(v.emailPlacedBody),
        emailPlacedItems: v.emailPlacedItems,
        emailOnDelivered: v.emailOnDelivered,
        emailDeliveredSubject: v.emailDeliveredSubject,
        emailDeliveredBody: nl(v.emailDeliveredBody),
        emailDeliveredItems: v.emailDeliveredItems,
        emailColor: v.emailColor,
        emailFooter: v.emailFooter,
        smtpReady: Boolean(r.smtpHost || env.smtp.host),
    };
};
const getOrderEmail = async () => pickOrderEmail(await getRow());
const updateOrderEmail = async (p: OrderEmailInput) => {
    await getRow();
    return pickOrderEmail(await prisma.integrationSetting.update({ where: { key: KEY }, data: p }));
};

export const integrationService = { getPublic, getForAdmin, update, sendMetaPurchase, getOrderSms, updateOrderSms, getOrderEmail, updateOrderEmail };
