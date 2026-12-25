import crypto from "crypto";
import { prisma } from "../../shared/prisma";
import { env } from "../../config/env";
import { ApiError } from "../../helpers/ApiError";
import { decryptSecret, isSecretsKeySet, nextSecret, secretState } from "../../utils/secretBox";
import { ApiProvider, CourierSettingsInput } from "./courier.validation";

const KEY = "main";

export const COURIER_URLS = {
    STEADFAST: { live: "https://portal.packzy.com/api/v1" },
    PATHAO: { live: "https://api-hermes.pathao.com", sandbox: "https://courier-api-sandbox.pathao.com" },
    REDX: { live: "https://openapi.redx.com.bd/v1.0.0-beta", sandbox: "https://sandbox.redx.com.bd/v1.0.0-beta" },
    PAPERFLY: { live: "https://api.paperfly.com.bd" },
    CARRYBEE: { live: "https://developers.carrybee.com", sandbox: "https://sandbox.carrybee.com" },
} as const;

export const COURIER_NAMES: Record<string, string> = { STEADFAST: "Steadfast", PATHAO: "Pathao", REDX: "RedX", PAPERFLY: "Paperfly", CARRYBEE: "Carrybee" };

const SECRET_KEYS = [
    "steadfastApiKey",
    "steadfastSecretKey",
    "pathaoClientId",
    "pathaoClientSecret",
    "pathaoUsername",
    "pathaoPassword",
    "redxApiToken",
    "paperflyUsername",
    "paperflyPassword",
    "paperflyApiKey",
    "carrybeeClientId",
    "carrybeeClientSecret",
    "carrybeeClientContext",
] as const;

const newToken = () => crypto.randomBytes(24).toString("hex");

// প্রথমবার ডাকলে তৈরি হয়; webhook token না থাকলে বানিয়ে দেয়
export const getCourierRow = async () => {
    const row = (await prisma.courierSetting.findUnique({ where: { key: KEY } })) ?? (await prisma.courierSetting.create({ data: { key: KEY, webhookToken: newToken() } }));
    if (row.webhookToken) return row;
    return prisma.courierSetting.update({ where: { key: KEY }, data: { webhookToken: newToken() } });
};

// আগের link বন্ধ করে নতুন webhook link
export const rotateWebhookToken = () => prisma.courierSetting.update({ where: { key: KEY }, data: { webhookToken: newToken() } });

// Courier-এর panel-এ বসানোর link (প্রতিটা courier-এর আলাদা)
export const webhookUrls = (token: string) =>
    Object.fromEntries(["STEADFAST", "PATHAO", "REDX", "PAPERFLY", "CARRYBEE"].map((p) => [p, `${env.uploads.publicUrl}/api/v1/couriers/webhook/${p.toLowerCase()}/${token}`]));
type Row = Awaited<ReturnType<typeof getCourierRow>>;

const READY: Record<ApiProvider, (r: Row) => boolean> = {
    STEADFAST: (r) => Boolean(r.steadfastApiKey && r.steadfastSecretKey),
    PATHAO: (r) => Boolean(r.pathaoClientId && r.pathaoClientSecret && r.pathaoUsername && r.pathaoPassword && r.pathaoStoreId),
    REDX: (r) => Boolean(r.redxApiToken),
    PAPERFLY: (r) => Boolean(r.paperflyUsername && r.paperflyPassword && r.paperflyApiKey && r.paperflyStoreName),
    CARRYBEE: (r) => Boolean(r.carrybeeClientId && r.carrybeeClientSecret && r.carrybeeClientContext && r.carrybeeStoreId),
};
const ENABLED: Record<ApiProvider, (r: Row) => boolean> = {
    STEADFAST: (r) => r.steadfastEnabled,
    PATHAO: (r) => r.pathaoEnabled,
    REDX: (r) => r.redxEnabled,
    PAPERFLY: (r) => r.paperflyEnabled,
    CARRYBEE: (r) => r.carrybeeEnabled,
};
const REQUIRED_TEXT: Record<ApiProvider, string> = {
    STEADFAST: "API Key and Secret Key",
    PATHAO: "Client ID, Client Secret, Username, Password and Store ID",
    REDX: "API token",
    PAPERFLY: "Username, Password, API key and Store name",
    CARRYBEE: "Client ID, Client Secret, Client Context and Store ID",
};

export const enabledProviders = (r: Row) => (Object.keys(READY) as ApiProvider[]).filter((p) => ENABLED[p](r) && READY[p](r));

export const getCourierSettingsForAdmin = async () => {
    const r = await getCourierRow();
    return {
        ...secretState(r, SECRET_KEYS),
        webhookToken: null,
        webhookUrls: webhookUrls(r.webhookToken!),
        secretsKeySet: isSecretsKeySet(),
        defaults: COURIER_URLS,
        ready: Object.fromEntries((Object.keys(READY) as ApiProvider[]).map((p) => [p, READY[p](r)])),
    };
};

export const updateCourierSettings = async (p: CourierSettingsInput) => {
    const current = await getCourierRow();
    if (SECRET_KEYS.some((k) => p[k]) && !isSecretsKeySet()) throw new ApiError(400, "Set SECRETS_KEY in the server .env first, then save the credentials");
    const secrets = Object.fromEntries(SECRET_KEYS.map((k) => [k, nextSecret(p[k], current[k])]));
    const data = { ...p, ...secrets };
    const merged = { ...current, ...data } as Row;
    for (const provider of Object.keys(READY) as ApiProvider[]) {
        if (ENABLED[provider](merged) && !READY[provider](merged)) throw new ApiError(400, `To turn on ${COURIER_NAMES[provider]}, fill ${REQUIRED_TEXT[provider]}`);
    }
    await prisma.courierSetting.update({ where: { key: KEY }, data });
    return getCourierSettingsForAdmin();
};

// API ডাকার সময় decrypt করা credentials
export const courierCredentials = async (provider: ApiProvider) => {
    const r = await getCourierRow();
    if (!ENABLED[provider](r) || !READY[provider](r)) throw new ApiError(400, `${COURIER_NAMES[provider]} is not set up. Add its API keys in Courier settings`);
    const d = decryptSecret;
    const base = (custom: string | null, sandbox: boolean, urls: { live: string; sandbox?: string }) => custom || (sandbox && urls.sandbox ? urls.sandbox : urls.live);
    return {
        row: r,
        STEADFAST: () => ({ baseUrl: base(r.steadfastBaseUrl, false, COURIER_URLS.STEADFAST), apiKey: d(r.steadfastApiKey), secretKey: d(r.steadfastSecretKey) }),
        PATHAO: () => ({
            baseUrl: base(r.pathaoBaseUrl, r.pathaoSandbox, COURIER_URLS.PATHAO),
            clientId: d(r.pathaoClientId),
            clientSecret: d(r.pathaoClientSecret),
            username: d(r.pathaoUsername),
            password: d(r.pathaoPassword),
            storeId: Number(r.pathaoStoreId),
            itemWeight: r.pathaoItemWeight,
        }),
        REDX: () => ({ baseUrl: base(r.redxBaseUrl, r.redxSandbox, COURIER_URLS.REDX), token: d(r.redxApiToken) }),
        PAPERFLY: () => ({
            baseUrl: base(r.paperflyBaseUrl, false, COURIER_URLS.PAPERFLY),
            username: d(r.paperflyUsername),
            password: d(r.paperflyPassword),
            apiKey: d(r.paperflyApiKey),
            storeName: r.paperflyStoreName as string,
        }),
        CARRYBEE: () => ({
            baseUrl: base(r.carrybeeBaseUrl, r.carrybeeSandbox, COURIER_URLS.CARRYBEE),
            clientId: d(r.carrybeeClientId),
            clientSecret: d(r.carrybeeClientSecret),
            clientContext: d(r.carrybeeClientContext),
            storeId: r.carrybeeStoreId as string,
        }),
    };
};
