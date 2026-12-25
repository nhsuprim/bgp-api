import crypto from "crypto";
import { Request } from "express";
import { Role } from "@prisma/client";
import { prisma } from "../shared/prisma";
import { env } from "../config/env";
import { ApiError } from "../helpers/ApiError";
import { jwtHelper } from "./jwt";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const sha256 = (value: string) => crypto.createHash("sha256").update(value).digest("hex");

const safeEqual = (a: string, b: string) => {
    const x = Buffer.from(a);
    const y = Buffer.from(b);
    return x.length === y.length && crypto.timingSafeEqual(x, y);
};

const sessionExpiry = () => new Date(Date.now() + env.session.idleDays * DAY);

export type ClientInfo = { userAgent?: string; ip?: string };

export const clientInfo = (req: Request): ClientInfo => ({
    userAgent: req.get("user-agent")?.slice(0, 300),
    ip: req.ip,
});

type TokenUser = { id: string; role: Role };
export type AuthTokens = { accessToken: string; refreshToken: string };

// Login হলে এই device-এর জন্য নতুন session
const create = async (user: TokenUser, client: ClientInfo = {}): Promise<AuthTokens & { sessionId: string }> => {
    // এই user-এর মেয়াদ শেষ হওয়া পুরনো session/চেনা browser পরিষ্কার
    const now = new Date();
    await Promise.all([
        prisma.session.deleteMany({ where: { userId: user.id, expiresAt: { lt: now } } }),
        prisma.trustedDevice.deleteMany({ where: { userId: user.id, expiresAt: { lt: now } } }),
    ]);

    const session = await prisma.session.create({
        data: {
            userId: user.id,
            // আসল hash নিচে বসে (token-এ session id লাগে)
            refreshHash: "pending",
            expiresAt: sessionExpiry(),
            userAgent: client.userAgent,
            ip: client.ip,
        },
        select: { id: true },
    });

    const refreshToken = jwtHelper.createRefreshToken({ userId: user.id, sid: session.id });
    await prisma.session.update({ where: { id: session.id }, data: { refreshHash: sha256(refreshToken) } });

    return {
        sessionId: session.id,
        accessToken: jwtHelper.createAccessToken({ userId: user.id, role: user.role, sid: session.id }),
        refreshToken,
    };
};

const expired = () => new ApiError(401, "Session expired");

// refreshToken দিয়ে নতুন accessToken। ১২ ঘণ্টা পার হলে refreshToken-ও বদলায়।
// আগের refreshToken-ও চলে (নবায়নের উত্তর পথে হারালে যেন logout না হয়)।
const refresh = async (token: string | undefined, client: ClientInfo = {}): Promise<AuthTokens> => {
    if (!token) throw expired();

    let payload;
    try {
        payload = jwtHelper.verifyRefreshToken(token);
    } catch {
        // JWT_REFRESH_SECRET বদলালে বা token নষ্ট হলে এখানে আসে
        throw expired();
    }

    const session = await prisma.session.findUnique({
        where: { id: payload.sid },
        select: {
            id: true,
            userId: true,
            refreshHash: true,
            prevRefreshHash: true,
            rotatedAt: true,
            expiresAt: true,
            user: { select: { id: true, role: true, status: true } },
        },
    });
    if (!session || session.userId !== payload.userId) throw expired();

    const now = Date.now();
    if (session.expiresAt.getTime() < now) {
        await prisma.session.delete({ where: { id: session.id } }).catch(() => null);
        throw expired();
    }

    // প্রতিটা নবায়নে account block কি না দেখা
    if (session.user.status !== "ACTIVE") {
        await prisma.session.deleteMany({ where: { userId: session.userId } });
        throw expired();
    }

    const presented = sha256(token);
    const isCurrent = safeEqual(presented, session.refreshHash);
    const isPrevious = !!session.prevRefreshHash && safeEqual(presented, session.prevRefreshHash);
    if (!isCurrent && !isPrevious) throw expired();

    const dueRotation = now - session.rotatedAt.getTime() >= env.session.rotateHours * HOUR;
    let refreshToken = token;

    if (dueRotation) {
        refreshToken = jwtHelper.createRefreshToken({ userId: session.userId, sid: session.id });
        // হাতে যেটা আছে সেটাই "আগের" হিসেবে থাকে, তাই নতুনটার উত্তর হারালেও logout হয় না
        const updated = await prisma.session.updateMany({
            where: { id: session.id, refreshHash: session.refreshHash },
            data: {
                refreshHash: sha256(refreshToken),
                prevRefreshHash: presented,
                rotatedAt: new Date(now),
                expiresAt: sessionExpiry(),
                lastUsedAt: new Date(now),
                ...(client.userAgent ? { userAgent: client.userAgent } : {}),
                ...(client.ip ? { ip: client.ip } : {}),
            },
        });
        // একই মুহূর্তে অন্য tab আগে বদলে দিয়েছে: পুরনোটাই চালু রাখো (সেটা এখন prev হিসেবে বৈধ)
        if (updated.count === 0) refreshToken = token;
    } else {
        await prisma.session.update({
            where: { id: session.id },
            data: { expiresAt: sessionExpiry(), lastUsedAt: new Date(now) },
        });
    }

    return {
        accessToken: jwtHelper.createAccessToken({ userId: session.user.id, role: session.user.role, sid: session.id }),
        refreshToken,
    };
};

// accessToken যাচাইয়ের পর database থেকে session আর account আবার দেখা
const validateAccess = async (userId: string, sid: string) => {
    const session = await prisma.session.findUnique({
        where: { id: sid },
        select: { userId: true, expiresAt: true, user: { select: { role: true, status: true } } },
    });
    if (!session || session.userId !== userId || session.expiresAt.getTime() < Date.now()) return null;
    if (session.user.status !== "ACTIVE") return null;
    return { userId, role: session.user.role, sessionId: sid };
};

// Logout: refreshToken (বা accessToken) থেকে এই device-এর session বের করে মোছে
const sessionIdFromTokens = (refreshToken?: string, accessToken?: string) => {
    if (refreshToken) {
        try {
            return jwtHelper.verifyRefreshToken(refreshToken, true).sid;
        } catch {
            // নিচে accessToken দেখা
        }
    }
    if (accessToken) {
        try {
            return jwtHelper.verifyAccessToken(accessToken).sid;
        } catch {
            return undefined;
        }
    }
    return undefined;
};

const revoke = async (sessionId?: string) => {
    if (!sessionId || !/^[a-f0-9]{24}$/i.test(sessionId)) return;
    await prisma.session.deleteMany({ where: { id: sessionId } });
};

// সব device থেকে logout (exceptSessionId দিলে সেটা বাদে)
const revokeAll = (userId: string, exceptSessionId?: string) =>
    prisma.session.deleteMany({ where: { userId, ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}) } });

// ---- চেনা browser (adcityDevice) ----

const isTrustedDevice = async (userId: string, deviceToken?: string) => {
    if (!deviceToken || deviceToken.length < 32 || deviceToken.length > 128) return false;
    const device = await prisma.trustedDevice.findUnique({
        where: { tokenHash: sha256(deviceToken) },
        select: { id: true, userId: true, expiresAt: true },
    });
    if (!device || device.userId !== userId || device.expiresAt.getTime() < Date.now()) return false;
    await prisma.trustedDevice.update({ where: { id: device.id }, data: { lastUsedAt: new Date() } });
    return true;
};

// OTP ঠিক হলে browser ১৮০ দিনের জন্য চেনা। মেয়াদ আর বাড়ে না, ১৮০ দিন পর আবার OTP।
// browser-এ আগে থেকে adcityDevice থাকলে (অন্য account-এর জন্য) সেই মানই রাখা হয়
const trustDevice = async (userId: string, client: ClientInfo = {}, existingToken?: string) => {
    const token = existingToken && /^[a-f0-9]{64}$/.test(existingToken) ? existingToken : crypto.randomBytes(32).toString("hex");
    const tokenHash = sha256(token);
    const expiresAt = new Date(Date.now() + env.session.trustedDeviceDays * DAY);

    const current = await prisma.trustedDevice.findUnique({ where: { tokenHash }, select: { id: true, userId: true } });
    if (current && current.userId !== userId) {
        // একই browser-এ অন্য কারো চিহ্ন: নতুন চিহ্ন বানাও
        return trustDevice(userId, client);
    }
    if (current) {
        await prisma.trustedDevice.update({ where: { id: current.id }, data: { expiresAt, lastUsedAt: new Date(), userAgent: client.userAgent } });
    } else {
        await prisma.trustedDevice.create({ data: { userId, tokenHash, expiresAt, userAgent: client.userAgent } });
    }
    return { token, expiresAt };
};

const forgetDevices = (userId: string) => prisma.trustedDevice.deleteMany({ where: { userId } });

export const authSession = {
    create,
    refresh,
    validateAccess,
    sessionIdFromTokens,
    revoke,
    revokeAll,
    isTrustedDevice,
    trustDevice,
    forgetDevices,
};
