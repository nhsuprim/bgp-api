import { CookieOptions, Response } from "express";
import { env } from "../config/env";

export const ACCESS_COOKIE = "accessToken";
export const REFRESH_COOKIE = "refreshToken";
// এই browser চেনার চিহ্ন (OTP দিয়ে একবার ঢুকলে ১৮০ দিন OTP লাগে না)। Logout-এ মোছে না।
export const DEVICE_COOKIE = "adcityDevice";
// refresh আর device cookie শুধু auth route-এ যায়; clearCookie-তেও হুবহু এই path
const AUTH_PATH = "/api/v1/auth";

const DAY = 24 * 60 * 60 * 1000;
const ACCESS_MAX_AGE = 15 * 60 * 1000;

const baseOptions = (path: string): CookieOptions => ({
    httpOnly: true,
    secure: env.isProd,
    sameSite: "lax",
    domain: env.cookieDomain,
    path,
});

// প্রতিবার set করলে refresh cookie-এর মেয়াদ আবার ৩৬৫ দিন হয়
const setAuthCookies = (res: Response, tokens: { accessToken: string; refreshToken: string }, remember = true) => {
    res.cookie(ACCESS_COOKIE, tokens.accessToken, { ...baseOptions("/"), maxAge: ACCESS_MAX_AGE });
    // remember না করলে browser বন্ধ হলে refresh cookie মুছে যাবে (session cookie)
    res.cookie(REFRESH_COOKIE, tokens.refreshToken, {
        ...baseOptions(AUTH_PATH),
        ...(remember ? { maxAge: env.session.idleDays * DAY } : {}),
    });
};

// শুধু login-এর দুটো cookie মোছে; adcityDevice থাকে
const clearAuthCookies = (res: Response) => {
    res.clearCookie(ACCESS_COOKIE, baseOptions("/"));
    res.clearCookie(REFRESH_COOKIE, baseOptions(AUTH_PATH));
};

const setDeviceCookie = (res: Response, token: string, expiresAt: Date) => {
    res.cookie(DEVICE_COOKIE, token, { ...baseOptions(AUTH_PATH), expires: expiresAt });
};

const clearDeviceCookie = (res: Response) => {
    res.clearCookie(DEVICE_COOKIE, baseOptions(AUTH_PATH));
};

export const cookieHelper = { setAuthCookies, clearAuthCookies, setDeviceCookie, clearDeviceCookie };
