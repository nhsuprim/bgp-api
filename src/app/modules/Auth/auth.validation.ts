import { z } from "zod";
import { BD_PHONE_REGEX, normalizePhone } from "../../utils/phone";

const phone = z
    .string({ error: "Mobile number is required" })
    .trim()
    .transform(normalizePhone)
    .refine((v) => BD_PHONE_REGEX.test(v), "Enter a valid mobile number (01XXXXXXXXX)");

const email = z.string({ error: "Email is required" }).trim().toLowerCase().pipe(z.email("Enter a valid email"));

const password = z.string({ error: "Password is required" }).min(8, "Password must be at least 8 characters").max(64, "Password is too long");

// email অথবা phone দুটোই চলবে
const identifier = z
    .string({ error: "Email or phone is required" })
    .trim()
    .min(3, "Email or phone is required")
    .transform((v) => (v.includes("@") ? v.toLowerCase() : normalizePhone(v)));

const code = z
    .string({ error: "Code is required" })
    .trim()
    .regex(/^\d{6}$/, "Enter the 6 digit code");

const register = z.object({
    name: z.string({ error: "Name is required" }).trim().min(2, "Name is too short").max(60, "Name is too long"),
    email,
    phone,
    address: z.string().trim().max(250, "Address is too long").nullable().optional(),
    password,
});

const verifyOtp = z.object({
    identifier,
    code,
    purpose: z.enum(["REGISTER", "LOGIN"]),
    rememberMe: z.boolean().optional(),
});

const resendOtp = z.object({
    identifier,
    purpose: z.enum(["REGISTER", "LOGIN", "RESET_PASSWORD"]),
});

const sendLoginOtp = z.object({ phone });

const login = z.object({
    identifier,
    password: z.string({ error: "Password is required" }).min(1, "Password is required"),
    rememberMe: z.boolean().optional(),
});

const challenge = z.string({ error: "Login expired. Please login again" }).min(20, "Login expired. Please login again").max(2000);

// নতুন browser: password-এর পর email OTP
const deviceOtp = z.object({ challenge, code });

const resendDeviceOtp = z.object({ challenge });

const forgotPassword = z.object({ identifier });

const google = z.object({
    credential: z.string({ error: "Google credential is required" }).min(10, "Invalid Google credential"),
});

const resetPassword = z.object({ identifier, code, password });

export const authValidation = {
    register,
    verifyOtp,
    resendOtp,
    sendLoginOtp,
    login,
    deviceOtp,
    resendDeviceOtp,
    forgotPassword,
    resetPassword,
    google,
};

export type RegisterInput = z.infer<typeof register>;
export type VerifyOtpInput = z.infer<typeof verifyOtp>;
export type ResendOtpInput = z.infer<typeof resendOtp>;
export type LoginInput = z.infer<typeof login>;
export type DeviceOtpInput = z.infer<typeof deviceOtp>;
export type ResetPasswordInput = z.infer<typeof resetPassword>;
