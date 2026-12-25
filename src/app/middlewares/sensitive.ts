import { NextFunction, Request, Response } from "express";
import bcrypt from "bcrypt";
import rateLimit from "express-rate-limit";
import { prisma } from "../shared/prisma";
import { ApiError } from "../helpers/ApiError";

// API key/secret-এর page: JWT ছাড়াও database থেকে আবার দেখা হয় user এখনো সক্রিয় admin কিনা
// (token চুরি হলে বা admin সরিয়ে দিলে সাথে সাথে বন্ধ)
export const freshAdmin = async (req: Request, _res: Response, next: NextFunction) => {
    try {
        const user = req.user ? await prisma.user.findUnique({ where: { id: req.user.userId }, select: { role: true, status: true } }) : null;
        if (!user || user.role !== "ADMIN" || user.status !== "ACTIVE") throw new ApiError(403, "Forbidden");
        next();
    } catch (error) {
        next(error);
    }
};

// Save করার আগে নিজের password আবার দিতে হয় (x-confirm-password header), ভুল হলে বারবার চেষ্টা আটকায়
export const confirmPasswordLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    keyGenerator: (req) => req.user?.userId ?? "anon",
    // শুধু ভুল password গোনা হয়
    skipSuccessfulRequests: true,
    message: { success: false, message: "Too many tries. Please wait 15 minutes", data: null },
});

export const confirmPassword = async (req: Request, _res: Response, next: NextFunction) => {
    try {
        const given = req.get("x-confirm-password") ?? "";
        if (!given) throw new ApiError(428, "Enter your admin password to save");
        const user = await prisma.user.findUnique({ where: { id: req.user!.userId }, select: { password: true } });
        if (!user?.password) throw new ApiError(403, "Set a password for your account first");
        if (!(await bcrypt.compare(given, user.password))) throw new ApiError(403, "Admin password is wrong");
        next();
    } catch (error) {
        next(error);
    }
};

// কোন ঘর বদলাল তার নাম log-এ (মান কখনো না)
export const audit = async (req: Request, action: string, fields: string[]) => {
    const user = await prisma.user.findUnique({ where: { id: req.user!.userId }, select: { name: true } });
    await prisma.auditLog.create({ data: { action, userId: req.user!.userId, userName: user?.name ?? "Admin", ip: req.ip ?? null, fields } });
};

export const lastChange = async (action: string) =>
    prisma.auditLog.findFirst({ where: { action }, orderBy: { createdAt: "desc" }, select: { userName: true, createdAt: true, fields: true } });
