import dotenv from "dotenv";
import path from "path";

dotenv.config({ path: path.join(process.cwd(), ".env"), quiet: true });

const required = (key: string): string => {
    const value = process.env[key];
    if (!value) throw new Error(`Missing environment variable: ${key}`);
    return value;
};

const num = (key: string, fallback: number): number => {
    const value = Number(process.env[key]);
    return Number.isFinite(value) && value > 0 ? value : fallback;
};

export const env = {
    nodeEnv: process.env.NODE_ENV ?? "development",
    isProd: process.env.NODE_ENV === "production",
    port: num("PORT", 5000),
    databaseUrl: required("DATABASE_URL"),
    jwt: {
        accessSecret: required("JWT_ACCESS_SECRET"),
        refreshSecret: required("JWT_REFRESH_SECRET"),
        accessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN ?? "15m",
    },
    // Login session-এর নিয়ম (দিন/ঘণ্টা)
    session: {
        // একদম না ঢুকলে এত দিন পর login শেষ; প্রতিবার ব্যবহারে আবার শুরু থেকে গোনে
        idleDays: num("SESSION_IDLE_DAYS", 365),
        // refreshToken নিজে এত ঘণ্টায় একবার বদলায়
        rotateHours: num("SESSION_ROTATE_HOURS", 12),
        // OTP দিয়ে চেনা browser এত দিন পর্যন্ত OTP ছাড়া ঢুকতে পারে
        trustedDeviceDays: num("TRUSTED_DEVICE_DAYS", 180),
    },
    corsOrigins: (process.env.CORS_ORIGINS ?? "")
        .split(",")
        .map((o) => o.trim())
        .filter(Boolean),
    cookieDomain: process.env.COOKIE_DOMAIN || undefined,
    smtp: {
        host: process.env.SMTP_HOST ?? "",
        port: num("SMTP_PORT", 465),
        secure: process.env.SMTP_SECURE !== "false",
        user: process.env.SMTP_USER ?? "",
        pass: process.env.SMTP_PASS ?? "",
        from: process.env.MAIL_FROM ?? "",
    },
    otp: {
        expiresMinutes: num("OTP_EXPIRES_MINUTES", 5),
        resendSeconds: num("OTP_RESEND_SECONDS", 60),
        maxAttempts: num("OTP_MAX_ATTEMPTS", 5),
    },
    uploads: {
        // project-এর ভিতরের folder (production-এ persistent volume/disk-এ রাখবে)
        dir: process.env.UPLOAD_DIR || "uploads",
        // ছবির public link-এর শুরু, যেমন https://api.bgp.com.bd
        publicUrl: (process.env.SERVER_PUBLIC_URL || `http://localhost:${num("PORT", 5000)}`).replace(/\/+$/, ""),
    },
    googleClientId: process.env.GOOGLE_CLIENT_ID ?? "",
    sms: {
        provider: (process.env.SMS_PROVIDER ?? "console") as "console" | "http",
        urlTemplate: process.env.SMS_URL_TEMPLATE ?? "",
        apiKey: process.env.SMS_API_KEY ?? "",
        senderId: process.env.SMS_SENDER_ID ?? "",
    },
    frontendUrl: process.env.FRONTEND_URL ?? "",
    // Payment/Courier secret encrypt করার key (64 hex)
    secretsKey: process.env.SECRETS_KEY ?? "",
    revalidateSecret: process.env.REVALIDATE_SECRET ?? "",
};
