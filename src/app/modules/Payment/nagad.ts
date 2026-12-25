import crypto from "crypto";
import { ApiError } from "../../helpers/ApiError";
import { httpJson, pickMessage } from "../../utils/httpJson";
import { nagadCredentials } from "./payment.settings";

// Nagad Merchant Checkout: initialize → complete (callBackUrl-এ পাঠাই) → callback → verify (server থেকে)
// sensitiveData: Nagad-এর public key দিয়ে RSA (PKCS#1 v1.5) encrypt, signature: আমাদের private key দিয়ে SHA256withRSA

type Creds = Awaited<ReturnType<typeof nagadCredentials>>;

const encrypt = (c: Creds, data: object) =>
    crypto.publicEncrypt({ key: c.publicKey, padding: crypto.constants.RSA_PKCS1_PADDING }, Buffer.from(JSON.stringify(data))).toString("base64");
const sign = (c: Creds, data: object) => crypto.createSign("SHA256").update(JSON.stringify(data)).sign(c.privateKey, "base64");
const verifySign = (c: Creds, text: string, signature: string) => {
    try {
        return crypto.createVerify("SHA256").update(text).verify(c.publicKey, signature, "base64");
    } catch {
        return false;
    }
};

// কিছু Node/OpenSSL version PKCS#1 v1.5 private decrypt বন্ধ রাখে, তখন হাতে হিসাব করি
const decrypt = (c: Creds, base64: string) => {
    const cipher = Buffer.from(base64, "base64");
    try {
        return crypto.privateDecrypt({ key: c.privateKey, padding: crypto.constants.RSA_PKCS1_PADDING }, cipher).toString("utf8");
    } catch {
        const jwk = crypto.createPrivateKey(c.privateKey).export({ format: "jwk" });
        const big = (v: string) => BigInt(`0x${Buffer.from(v, "base64url").toString("hex")}`);
        const n = big(jwk.n as string);
        const d = big(jwk.d as string);
        const k = Buffer.from(jwk.n as string, "base64url").length;
        let result = 1n;
        let base = BigInt(`0x${cipher.toString("hex")}`) % n;
        let e = d;
        while (e > 0n) {
            if (e & 1n) result = (result * base) % n;
            e >>= 1n;
            base = (base * base) % n;
        }
        const em = Buffer.from(result.toString(16).padStart(k * 2, "0"), "hex");
        const sep = em.indexOf(0, 2);
        if (em[0] !== 0 || em[1] !== 2 || sep < 10) throw new ApiError(502, "Nagad: could not read the response. Check the Nagad keys");
        return em.subarray(sep + 1).toString("utf8");
    }
};

// Asia/Dhaka সময়, YYYYMMDDHHmmss
const dhakaStamp = () => new Date(Date.now() + 6 * 3600 * 1000).toISOString().replace(/[-:T]/g, "").slice(0, 14);

const headers = (ip: string, mobile: boolean) => ({
    "X-KM-Api-Version": "v-0.2.0",
    "X-KM-IP-V4": /^\d{1,3}(\.\d{1,3}){3}$/.test(ip) && !ip.startsWith("127.") ? ip : "103.100.100.100",
    "X-KM-Client-Type": mobile ? "MOBILE_WEB" : "PC_WEB",
});

export const nagad = {
    create: async (p: { amount: number; orderId: string; callbackURL: string; ip: string; mobile: boolean; info: Record<string, string> }) => {
        const c = await nagadCredentials();
        const h = headers(p.ip, p.mobile);
        const dateTime = dhakaStamp();
        const initData = { merchantId: c.merchantId, datetime: dateTime, orderId: p.orderId, challenge: crypto.randomBytes(20).toString("hex") };
        const init = await httpJson<Record<string, string>>(`${c.baseUrl}/check-out/initialize/${c.merchantId}/${p.orderId}`, {
            label: "Nagad",
            headers: h,
            body: { accountNumber: c.merchantNumber, dateTime, sensitiveData: encrypt(c, initData), signature: sign(c, initData) },
        });
        if (!init.data.sensitiveData) throw new ApiError(502, `Nagad: ${pickMessage(init.data, "could not start the payment")}`);
        const plain = decrypt(c, init.data.sensitiveData);
        if (!init.data.signature || !verifySign(c, plain, init.data.signature)) throw new ApiError(502, "Nagad: response signature did not match. Check the Nagad public key");
        const { paymentReferenceId, challenge } = JSON.parse(plain) as { paymentReferenceId?: string; challenge?: string };
        if (!paymentReferenceId || !challenge) throw new ApiError(502, "Nagad: incomplete response");

        const completeData = { merchantId: c.merchantId, orderId: p.orderId, currencyCode: "050", amount: p.amount.toFixed(2), challenge };
        const done = await httpJson<Record<string, string>>(`${c.baseUrl}/check-out/complete/${paymentReferenceId}`, {
            label: "Nagad",
            headers: h,
            body: { sensitiveData: encrypt(c, completeData), signature: sign(c, completeData), merchantCallbackURL: p.callbackURL, additionalMerchantInfo: p.info },
        });
        if (done.data.status !== "Success" || !done.data.callBackUrl) throw new ApiError(502, `Nagad: ${pickMessage(done.data, "could not start the payment")}`);
        return { paymentId: paymentReferenceId, url: done.data.callBackUrl };
    },

    verify: async (paymentRefId: string) => {
        const c = await nagadCredentials();
        const { data } = await httpJson<Record<string, string>>(`${c.baseUrl}/verify/payment/${encodeURIComponent(paymentRefId)}`, {
            label: "Nagad",
            headers: { "X-KM-Api-Version": "v-0.2.0", "X-KM-Client-Type": "PC_WEB", "X-KM-IP-V4": "103.100.100.100" },
        });
        return data;
    },
};
