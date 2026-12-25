import crypto from "crypto";
import jwt, { SignOptions } from "jsonwebtoken";
import { Role } from "@prisma/client";
import { env } from "../config/env";

// sid = database-এর Session id (প্রতিটা device-এর আলাদা)
export type AccessPayload = { userId: string; role: Role; sid: string };
// n = random মান, যাতে প্রতিবার নতুন token আলাদা হয়
export type RefreshPayload = { userId: string; sid: string; n: string };
// Password ঠিক হওয়ার পর OTP ধাপের জন্য ছোট মেয়াদের প্রমাণ। ph = password hash-এর ছাপ (password বদলালে বাতিল)
export type LoginChallengePayload = { userId: string; ph: string; typ: "device-login" };

const CHALLENGE_AUDIENCE = "device-login";
// আলাদা চাবি, যাতে challenge কখনো accessToken হিসেবে না চলে
const challengeSecret = () => `${env.jwt.accessSecret}:device-login`;

const createAccessToken = (payload: AccessPayload) =>
    jwt.sign(payload, env.jwt.accessSecret, {
        expiresIn: env.jwt.accessExpiresIn as SignOptions["expiresIn"],
    });

// মেয়াদ database-এর Session ঠিক করে; JWT-র নিজের মেয়াদ তার চেয়ে বেশি রাখা
const createRefreshToken = (payload: Omit<RefreshPayload, "n">) =>
    jwt.sign({ ...payload, n: crypto.randomBytes(16).toString("hex") }, env.jwt.refreshSecret, {
        expiresIn: `${env.session.idleDays + 1}d` as SignOptions["expiresIn"],
    });

const verifyAccessToken = (token: string) => jwt.verify(token, env.jwt.accessSecret) as AccessPayload;

const verifyRefreshToken = (token: string, ignoreExpiration = false) =>
    jwt.verify(token, env.jwt.refreshSecret, { ignoreExpiration }) as RefreshPayload;

const createLoginChallenge = (payload: Omit<LoginChallengePayload, "typ">) =>
    jwt.sign({ ...payload, typ: "device-login" }, challengeSecret(), {
        expiresIn: "15m",
        audience: CHALLENGE_AUDIENCE,
    });

const verifyLoginChallenge = (token: string) => {
    const payload = jwt.verify(token, challengeSecret(), { audience: CHALLENGE_AUDIENCE }) as LoginChallengePayload;
    if (payload.typ !== "device-login") throw new jwt.JsonWebTokenError("invalid challenge");
    return payload;
};

export const jwtHelper = {
    createAccessToken,
    createRefreshToken,
    verifyAccessToken,
    verifyRefreshToken,
    createLoginChallenge,
    verifyLoginChallenge,
};
