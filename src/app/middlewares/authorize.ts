import { NextFunction, Request, Response } from "express";
import { ApiError } from "../helpers/ApiError";
import { prisma } from "../shared/prisma";
import { cleanStaffPermissions, hasPermission, PermissionKey } from "../utils/permissions";

// STAFF-এর permission প্রতি request-এ database থেকে: role বদলালে বা account বন্ধ করলে সাথে সাথে কাজ করে
export const staffPermissions = async (userId: string) => {
    const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { role: true, status: true, staffRole: { select: { permissions: true } } },
    });
    if (!user || user.role !== "STAFF" || user.status !== "ACTIVE") return null;
    return cleanStaffPermissions(user.staffRole?.permissions ?? []);
};

export const authorize =
    (...keys: PermissionKey[]) =>
    async (req: Request, _res: Response, next: NextFunction) => {
        try {
            if (!req.user) throw new ApiError(401, "Unauthorized");
            if (req.user.role === "STAFF") {
                const allowed = await staffPermissions(req.user.userId);
                if (!allowed) throw new ApiError(401, "Session expired");
                if (!keys.every((key) => allowed.includes(key))) throw new ApiError(403, "Forbidden");
                return next();
            }
            if (!keys.every((key) => hasPermission(req.user!.role, key))) throw new ApiError(403, "Forbidden");
            next();
        } catch (error) {
            next(error);
        }
    };
