import crypto from "crypto";
import { ApiError } from "../../helpers/ApiError";
import { httpJson, pickMessage } from "../../utils/httpJson";
import { bkashCredentials } from "./payment.settings";

// bKash Tokenized Checkout (v1.2.0-beta)
// grant token → create (bkashURL-এ পাঠাই) → customer pay করে callback-এ ফেরে → execute (server থেকে)

type Creds = Awaited<ReturnType<typeof bkashCredentials>>;
type Token = { idToken: string; refreshToken: string; expiresAt: number };

// credentials বদলালে পুরনো token আর চলবে না, তাই key হিসেবে hash
const tokens = new Map<string, Token>();
const credKey = (c: Creds) => crypto.createHash("sha256").update(`${c.baseUrl}|${c.appKey}|${c.username}`).digest("hex");

const tokenRequest = async (c: Creds, path: "grant" | "refresh", refreshToken?: string) => {
    const { data } = await httpJson<Record<string, string | number>>(`${c.baseUrl}/tokenized/checkout/token/${path}`, {
        label: "bKash",
        headers: { username: c.username, password: c.password },
        body: { app_key: c.appKey, app_secret: c.appSecret, ...(refreshToken && { refresh_token: refreshToken }) },
    });
    if (!data.id_token) throw new ApiError(502, `bKash: ${pickMessage(data, "could not log in. Check the bKash credentials")}`);
    const token: Token = {
        idToken: String(data.id_token),
        refreshToken: String(data.refresh_token ?? ""),
        expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000 - 5 * 60 * 1000,
    };
    tokens.set(credKey(c), token);
    return token.idToken;
};

const idToken = async (c: Creds) => {
    const cached = tokens.get(credKey(c));
    if (cached && cached.expiresAt > Date.now()) return cached.idToken;
    if (cached?.refreshToken) {
        try {
            return await tokenRequest(c, "refresh", cached.refreshToken);
        } catch {
            // refresh না হলে নতুন করে grant
        }
    }
    return tokenRequest(c, "grant");
};

const call = async (path: string, body: Record<string, unknown>, timeoutMs = 30000) => {
    const c = await bkashCredentials();
    const { data } = await httpJson<Record<string, string>>(`${c.baseUrl}/tokenized/checkout/${path}`, {
        label: "bKash",
        timeoutMs,
        headers: { Authorization: await idToken(c), "X-APP-Key": c.appKey },
        body,
    });
    return data;
};

const amountText = (n: number) => n.toFixed(2);

export const bkash = {
    // Admin "Test connection"
    testConnection: async () => {
        const c = await bkashCredentials();
        tokens.delete(credKey(c));
        await tokenRequest(c, "grant");
        return true;
    },

    create: async (p: { amount: number; invoice: string; payerReference: string; callbackURL: string }) => {
        const data = await call("create", {
            mode: "0011",
            payerReference: p.payerReference,
            callbackURL: p.callbackURL,
            amount: amountText(p.amount),
            currency: "BDT",
            intent: "sale",
            merchantInvoiceNumber: p.invoice,
        });
        if (data.statusCode !== "0000" || !data.paymentID || !data.bkashURL) throw new ApiError(502, `bKash: ${pickMessage(data, "could not start the payment")}`);
        return { paymentId: data.paymentID, url: data.bkashURL };
    },

    // execute-এ timeout হলে query করে নিশ্চিত হই (bKash-এর নির্দেশনা)
    execute: async (paymentID: string) => {
        try {
            return await call("execute", { paymentID }, 30000);
        } catch {
            return call("payment/status", { paymentID });
        }
    },

    query: (paymentID: string) => call("payment/status", { paymentID }),

    refund: async (p: { paymentID: string; trxID: string; amount: number; reason: string; sku: string }) => {
        const data = await call("payment/refund", { paymentID: p.paymentID, trxID: p.trxID, amount: amountText(p.amount), sku: p.sku, reason: p.reason });
        if (!data.refundTrxID || (data.transactionStatus && data.transactionStatus !== "Completed")) throw new ApiError(502, `bKash refund: ${pickMessage(data, "failed")}`);
        return { refundTrxId: data.refundTrxID };
    },
};
