import crypto from "crypto";
import { prisma } from "../../shared/prisma";
import { env } from "../../config/env";
import { ApiError } from "../../helpers/ApiError";
import { decryptSecret, isSecretsKeySet, nextSecret, secretState } from "../../utils/secretBox";
import { revalidateFrontend } from "../../utils/revalidateFrontend";
import { PaymentSettingsInput } from "./payment.validation";

const KEY = "main";

export const BKASH_URLS = { sandbox: "https://tokenized.sandbox.bka.sh/v1.2.0-beta", live: "https://tokenized.pay.bka.sh/v1.2.0-beta" };
// Nagad onboarding-এর সময় যে URL দেয় সেটা admin থেকে বসানো যায়; না দিলে এগুলো
export const NAGAD_URLS = { sandbox: "http://sandbox.mynagad.com:10080/remote-payment-gateway-1.0/api/dfs", live: "https://api.mynagad.com/api/dfs" };

const SECRET_KEYS = ["bkashAppKey", "bkashAppSecret", "bkashUsername", "bkashPassword", "nagadPublicKey", "nagadPrivateKey"] as const;

export const getGatewayRow = async () => (await prisma.paymentGatewaySetting.findUnique({ where: { key: KEY } })) ?? prisma.paymentGatewaySetting.create({ data: { key: KEY } });

type Row = Awaited<ReturnType<typeof getGatewayRow>>;

const bkashReady = (r: Row) => Boolean(r.bkashAppKey && r.bkashAppSecret && r.bkashUsername && r.bkashPassword);
const nagadReady = (r: Row) => Boolean(r.nagadMerchantId && r.nagadMerchantNumber && r.nagadPublicKey && r.nagadPrivateKey);

// Checkout-এ কোনগুলো দেখাবে
export const activeGateways = async () => {
    const r = await getGatewayRow();
    return { bkash: r.bkashEnabled && bkashReady(r), nagad: r.nagadEnabled && nagadReady(r), unpaidTimeoutMinutes: r.unpaidTimeoutMinutes };
};

export const getGatewaySettingsForAdmin = async () => {
    const r = await getGatewayRow();
    return {
        ...secretState(r, SECRET_KEYS),
        secretsKeySet: isSecretsKeySet(),
        defaults: { bkash: BKASH_URLS, nagad: NAGAD_URLS },
        callbackUrls: { bkash: `${serverUrl()}/api/v1/payments/bkash/callback`, nagad: `${serverUrl()}/api/v1/payments/nagad/callback` },
    };
};

export const serverUrl = () => env.uploads.publicUrl;

const toPem = (key: string, type: "PUBLIC" | "PRIVATE") => {
    const body = key.replace(/-----(BEGIN|END)[A-Z ]+-----/g, "").replace(/\s+/g, "");
    return `-----BEGIN ${type} KEY-----\n${body.match(/.{1,64}/g)?.join("\n") ?? ""}\n-----END ${type} KEY-----`;
};

// Nagad key ঠিকমতো দেওয়া হয়েছে কিনা আগেই ধরা (ভুল key-তে checkout-এ গিয়ে আটকায়)
const checkKey = (key: string, type: "PUBLIC" | "PRIVATE") => {
    try {
        const pem = toPem(key, type);
        if (type === "PUBLIC") crypto.createPublicKey(pem);
        else crypto.createPrivateKey(pem);
        return pem;
    } catch {
        throw new ApiError(400, `Nagad ${type === "PUBLIC" ? "public" : "private"} key is not valid. Paste the full key Nagad gave you`);
    }
};

export const updateGatewaySettings = async (p: PaymentSettingsInput) => {
    const current = await getGatewayRow();
    const hasNewSecret = SECRET_KEYS.some((k) => p[k]);
    if (hasNewSecret && !isSecretsKeySet()) throw new ApiError(400, "Set SECRETS_KEY in the server .env first, then save the credentials");

    const data = {
        bkashEnabled: p.bkashEnabled,
        bkashSandbox: p.bkashSandbox,
        bkashBaseUrl: p.bkashBaseUrl,
        bkashAppKey: nextSecret(p.bkashAppKey, current.bkashAppKey),
        bkashAppSecret: nextSecret(p.bkashAppSecret, current.bkashAppSecret),
        bkashUsername: nextSecret(p.bkashUsername, current.bkashUsername),
        bkashPassword: nextSecret(p.bkashPassword, current.bkashPassword),
        nagadEnabled: p.nagadEnabled,
        nagadSandbox: p.nagadSandbox,
        nagadBaseUrl: p.nagadBaseUrl,
        nagadMerchantId: p.nagadMerchantId,
        nagadMerchantNumber: p.nagadMerchantNumber,
        nagadPublicKey: nextSecret(p.nagadPublicKey && checkKey(p.nagadPublicKey, "PUBLIC"), current.nagadPublicKey),
        nagadPrivateKey: nextSecret(p.nagadPrivateKey && checkKey(p.nagadPrivateKey, "PRIVATE"), current.nagadPrivateKey),
        unpaidTimeoutMinutes: p.unpaidTimeoutMinutes,
    };
    const merged = { ...current, ...data };
    if (merged.bkashEnabled && !bkashReady(merged)) throw new ApiError(400, "To turn on bKash, fill App Key, App Secret, Username and Password");
    if (merged.nagadEnabled && !nagadReady(merged)) throw new ApiError(400, "To turn on Nagad, fill Merchant ID, Merchant Number, Nagad public key and your private key");

    await prisma.paymentGatewaySetting.update({ where: { key: KEY }, data });
    await revalidateFrontend(["order-settings"]);
    return getGatewaySettingsForAdmin();
};

// API ডাকার সময় decrypt করা credentials (কখনো response-এ যায় না)
export const bkashCredentials = async () => {
    const r = await getGatewayRow();
    if (!r.bkashEnabled || !bkashReady(r)) throw new ApiError(400, "bKash payment is not available right now");
    return {
        baseUrl: r.bkashBaseUrl || (r.bkashSandbox ? BKASH_URLS.sandbox : BKASH_URLS.live),
        appKey: decryptSecret(r.bkashAppKey),
        appSecret: decryptSecret(r.bkashAppSecret),
        username: decryptSecret(r.bkashUsername),
        password: decryptSecret(r.bkashPassword),
    };
};

export const nagadCredentials = async () => {
    const r = await getGatewayRow();
    if (!r.nagadEnabled || !nagadReady(r)) throw new ApiError(400, "Nagad payment is not available right now");
    return {
        baseUrl: r.nagadBaseUrl || (r.nagadSandbox ? NAGAD_URLS.sandbox : NAGAD_URLS.live),
        merchantId: r.nagadMerchantId as string,
        merchantNumber: r.nagadMerchantNumber as string,
        publicKey: decryptSecret(r.nagadPublicKey),
        privateKey: decryptSecret(r.nagadPrivateKey),
    };
};
