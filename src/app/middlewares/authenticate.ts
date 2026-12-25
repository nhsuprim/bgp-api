import { NextFunction, Request, Response } from "express";
import { ApiError } from "../helpers/ApiError";
import { jwtHelper } from "../utils/jwt";
import { ACCESS_COOKIE } from "../utils/cookies";
import { authSession } from "../utils/authSession";

const readToken = (req: Request) => {
    const header = req.headers.authorization;
    return req.cookies?.[ACCESS_COOKIE] ?? (header?.startsWith("Bearer ") ? header.slice(7) : undefined);
};

const verify = (token: string) => {
    try {
        const payload = jwtHelper.verifyAccessToken(token);
        return payload.sid ? payload : null;
    } catch {
        return null;
    }
};

// প্রতিটা request-এ database থেকে দেখা: session আছে কি না আর account block কি না।
// Database-এ সমস্যা হলে 503 (401 নয়), যাতে browser login ছেড়ে না দেয়।
export const authenticate = async (req: Request, _res: Response, next: NextFunction) => {
    try {
        const token = readToken(req);
        if (!token) throw new ApiError(401, "Unauthorized");

        const payload = verify(token);
        if (!payload) throw new ApiError(401, "Session expired");

        const user = await authSession.validateAccess(payload.userId, payload.sid);
        if (!user) throw new ApiError(401, "Session expired");

        req.user = user;
        next();
    } catch (error) {
        if (error instanceof ApiError) return next(error);
        console.error(error);
        next(new ApiError(503, "Server is busy. Please try again"));
    }
};

// Login থাকলে req.user বসায়, না থাকলে (বা মেয়াদ শেষ হলে) guest হিসেবে চলে
export const optionalAuth = async (req: Request, _res: Response, next: NextFunction) => {
    const token = readToken(req);
    const payload = token ? verify(token) : null;
    if (payload) {
        try {
            const user = await authSession.validateAccess(payload.userId, payload.sid);
            if (user) req.user = user;
        } catch {
            // guest
        }
    }
    next();
};
