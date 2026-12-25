import { NextFunction, Request, Response } from "express";
import { authService } from "./auth.services";
import { ACCESS_COOKIE, cookieHelper, DEVICE_COOKIE, REFRESH_COOKIE } from "../../utils/cookies";
import { clientInfo } from "../../utils/authSession";
import { ApiError } from "../../helpers/ApiError";

const register = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const result = await authService.register(req.body);
        res.status(201).json({ success: true, message: "OTP sent to your email", data: result });
    } catch (error) {
        next(error);
    }
};

const verifyOtp = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { user, tokens } = await authService.verifyOtp(req.body, clientInfo(req));
        cookieHelper.setAuthCookies(res, tokens, req.body.rememberMe ?? true);
        res.status(200).json({ success: true, message: "Verified successfully", data: user });
    } catch (error) {
        next(error);
    }
};

const sendLoginOtp = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const result = await authService.sendLoginOtp(req.body.phone);
        res.status(200).json({ success: true, message: "OTP sent to your mobile", data: result });
    } catch (error) {
        next(error);
    }
};

const resendOtp = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const result = await authService.resendOtp(req.body);
        res.status(200).json({ success: true, message: "A new code has been sent", data: result });
    } catch (error) {
        next(error);
    }
};

const login = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const result = await authService.login(req.body, clientInfo(req), req.cookies?.[DEVICE_COOKIE]);
        if ("requiresDeviceOtp" in result) {
            res.status(200).json({
                success: true,
                message: "New browser. We sent a 6 digit code to your email",
                data: { requiresVerification: false, requiresDeviceOtp: true, challenge: result.challenge, otp: result.otp },
            });
            return;
        }
        if (result.requiresVerification) {
            res.status(200).json({
                success: true,
                message: "Please verify your account. OTP sent to your email",
                data: { requiresVerification: true, otp: result.otp },
            });
            return;
        }
        cookieHelper.setAuthCookies(res, result.tokens, req.body.rememberMe ?? false);
        res.status(200).json({
            success: true,
            message: "Logged in successfully",
            data: { requiresVerification: false, requiresDeviceOtp: false, user: result.user },
        });
    } catch (error) {
        next(error);
    }
};

// নতুন browser-এর OTP: ঠিক হলে browser ১৮০ দিন চেনা (adcityDevice) + login cookie
const verifyDeviceOtp = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { user, tokens, device } = await authService.verifyDeviceOtp(req.body, clientInfo(req), req.cookies?.[DEVICE_COOKIE]);
        cookieHelper.setDeviceCookie(res, device.token, device.expiresAt);
        cookieHelper.setAuthCookies(res, tokens, true);
        res.status(200).json({ success: true, message: "Logged in successfully", data: user });
    } catch (error) {
        next(error);
    }
};

const resendDeviceOtp = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const result = await authService.resendDeviceOtp(req.body.challenge);
        res.status(200).json({ success: true, message: "A new code has been sent", data: result });
    } catch (error) {
        next(error);
    }
};

const googleLogin = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { user, tokens, isNew } = await authService.googleLogin(req.body.credential, clientInfo(req));
        cookieHelper.setAuthCookies(res, tokens, true);
        res.status(isNew ? 201 : 200).json({ success: true, message: "Logged in with Google", data: user });
    } catch (error) {
        next(error);
    }
};

// cookie শুধু তখনই মোছে যখন session সত্যিই শেষ (401)। Server/database সমস্যায় (5xx) login থেকে যায়।
const refresh = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const tokens = await authService.refresh(req.cookies?.[REFRESH_COOKIE], clientInfo(req));
        cookieHelper.setAuthCookies(res, tokens, true);
        res.status(200).json({ success: true, message: "Session refreshed", data: null });
    } catch (error) {
        if (error instanceof ApiError && error.statusCode === 401) {
            cookieHelper.clearAuthCookies(res);
            return next(error);
        }
        console.error(error);
        next(new ApiError(503, "Server is busy. Please try again"));
    }
};

// শুধু এই device-এর session আর login-এর দুটো cookie; adcityDevice থাকে
const logout = async (req: Request, res: Response, next: NextFunction) => {
    try {
        await authService.logout(req.cookies?.[REFRESH_COOKIE], req.cookies?.[ACCESS_COOKIE]).catch((error) => console.error(error));
        cookieHelper.clearAuthCookies(res);
        res.status(200).json({ success: true, message: "Logged out successfully", data: null });
    } catch (error) {
        next(error);
    }
};

const me = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const result = await authService.me(req.user!.userId);
        res.status(200).json({ success: true, message: "Retrieved successfully", data: result });
    } catch (error) {
        next(error);
    }
};

const forgotPassword = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const result = await authService.forgotPassword(req.body.identifier);
        res.status(200).json({ success: true, message: "OTP sent to your email", data: result });
    } catch (error) {
        next(error);
    }
};

const resetPassword = async (req: Request, res: Response, next: NextFunction) => {
    try {
        await authService.resetPassword(req.body);
        cookieHelper.clearAuthCookies(res);
        res.status(200).json({ success: true, message: "Password reset successfully. Please login", data: null });
    } catch (error) {
        next(error);
    }
};

export const authController = {
    register,
    verifyOtp,
    sendLoginOtp,
    resendOtp,
    login,
    verifyDeviceOtp,
    resendDeviceOtp,
    googleLogin,
    refresh,
    logout,
    me,
    forgotPassword,
    resetPassword,
};
