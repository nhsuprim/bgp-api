import { Router } from "express";
import rateLimit from "express-rate-limit";
import { authController } from "./auth.controllers";
import { authValidation } from "./auth.validation";
import { validateRequest } from "../../middlewares/validateRequest";
import { authenticate } from "../../middlewares/authenticate";

const router = Router();

// OTP/login-এ brute force আটকাতে
const strictLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: (_req, res) => {
        res.status(429).json({ success: false, message: "Too many requests. Please try again later", data: null });
    },
});

router.post("/register", strictLimiter, validateRequest(authValidation.register), authController.register);
router.post("/verify-otp", strictLimiter, validateRequest(authValidation.verifyOtp), authController.verifyOtp);
router.post("/resend-otp", strictLimiter, validateRequest(authValidation.resendOtp), authController.resendOtp);
router.post("/login", strictLimiter, validateRequest(authValidation.login), authController.login);
router.post("/login/device-otp", strictLimiter, validateRequest(authValidation.deviceOtp), authController.verifyDeviceOtp);
router.post("/login/device-otp/resend", strictLimiter, validateRequest(authValidation.resendDeviceOtp), authController.resendDeviceOtp);
router.post("/login/otp", strictLimiter, validateRequest(authValidation.sendLoginOtp), authController.sendLoginOtp);
router.post("/google", strictLimiter, validateRequest(authValidation.google), authController.googleLogin);
router.post("/forgot-password", strictLimiter, validateRequest(authValidation.forgotPassword), authController.forgotPassword);
router.post("/reset-password", strictLimiter, validateRequest(authValidation.resetPassword), authController.resetPassword);
router.post("/refresh", authController.refresh);
router.post("/logout", authController.logout);
router.get("/me", authenticate, authController.me);

export const authRoutes = router;
