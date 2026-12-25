import crypto from "crypto";
import { env } from "../config/env";
import { ApiError } from "../helpers/ApiError";

// Payment/Courier-এর API secret database-এ AES-256-GCM দিয়ে encrypt করে রাখা হয়।
// Key থাকে শুধু .env-এর SECRETS_KEY-তে (64টা hex অক্ষর), তাই database ফাঁস হলেও secret পড়া যায় না।
const PREFIX = "enc:v1:";

const getKey = () => {
    const hex = env.secretsKey;
    if (!/^[0-9a-f]{64}$/i.test(hex)) throw new ApiError(500, "SECRETS_KEY is missing or invalid in the server .env (needs 64 hex characters)");
    return Buffer.from(hex, "hex");
};

export const isSecretsKeySet = () => /^[0-9a-f]{64}$/i.test(env.secretsKey);

export const encryptSecret = (plain: string) => {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", getKey(), iv);
    const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
    return `${PREFIX}${Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64")}`;
};

export const decryptSecret = (stored: string | null | undefined) => {
    if (!stored) return "";
    if (!stored.startsWith(PREFIX)) throw new ApiError(500, "Stored secret is not encrypted");
    const raw = Buffer.from(stored.slice(PREFIX.length), "base64");
    const decipher = crypto.createDecipheriv("aes-256-gcm", getKey(), raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    try {
        return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
    } catch {
        throw new ApiError(500, "Could not read a saved secret. Was SECRETS_KEY changed? Please enter the credentials again");
    }
};

// Admin form: খালি রাখলে আগেরটা থাকে, নতুন দিলে encrypt হয়ে বদলায়
export const nextSecret = (input: string | undefined, current: string | null) => (input ? encryptSecret(input) : current);

// Admin-কে secret কখনো ফেরত দেওয়া হয় না, শুধু বসানো আছে কিনা
export const secretState = <T extends Record<string, unknown>, K extends keyof T>(row: T, keys: readonly K[]) => {
    const out: Record<string, unknown> = { ...row };
    for (const k of keys) {
        out[k as string] = null;
        out[`${String(k)}Set`] = Boolean(row[k]);
    }
    return out as Omit<T, K> & Record<K, null> & Record<`${K & string}Set`, boolean>;
};
