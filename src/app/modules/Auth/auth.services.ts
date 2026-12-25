import bcrypt from "bcrypt";
import crypto from "crypto";
import { integrationConfig } from "../Integration/integration.services";
import { OAuth2Client } from "google-auth-library";
import { Prisma, User } from "@prisma/client";
import { prisma } from "../../shared/prisma";
import { env } from "../../config/env";
import { ApiError } from "../../helpers/ApiError";
import { jwtHelper } from "../../utils/jwt";
import { otpHelper } from "../../utils/otp";
import { authSession, ClientInfo } from "../../utils/authSession";
import { isEmail, maskEmail, maskPhone } from "../../utils/phone";
import { PERMISSIONS, STAFF_ASSIGNABLE } from "../../utils/permissions";
import { staffPermissions } from "../../middlewares/authorize";
import { DeviceOtpInput, LoginInput, RegisterInput, ResendOtpInput, ResetPasswordInput, VerifyOtpInput } from "./auth.validation";

const SALT_ROUNDS = 12;
const googleClient = new OAuth2Client();

export const publicUserSelect = {
    id: true,
    name: true,
    email: true,
    phone: true,
    role: true,
    avatar: true,
    rewardPoints: true,
    isVerified: true,
    phoneVerified: true,
    password: true,
    createdAt: true,
} satisfies Prisma.UserSelect;

// password hash কখনো বাইরে যায় না; শুধু আছে কিনা (hasPassword)
export const toPublicUser = (user: Pick<User, keyof typeof publicUserSelect>) => {
    const { password, ...rest } = user;
    return { ...rest, hasPassword: Boolean(password) };
};

const ADMIN_PERMISSIONS = [...STAFF_ASSIGNABLE, PERMISSIONS.INTEGRATION_MANAGE, PERMISSIONS.STAFF_MANAGE];

// Login/me-তে user-এর সাথে admin panel-এর কোন অংশ খোলা তা (frontend menu সাজায়; আসল যাচাই server-এ)
export const toSessionUser = async (user: Pick<User, keyof typeof publicUserSelect>) => {
    const base = toPublicUser(user);
    if (user.role === "ADMIN") return { ...base, permissions: ADMIN_PERMISSIONS as string[], staffRole: null };
    if (user.role === "STAFF") {
        const found = await prisma.user.findUnique({ where: { id: user.id }, select: { staffRole: { select: { name: true } } } });
        return { ...base, permissions: ((await staffPermissions(user.id)) ?? []) as string[], staffRole: found?.staffRole?.name ?? null };
    }
    return { ...base, permissions: [] as string[], staffRole: null };
};

// Staff-এর password শুধু admin বদলায়; OTP/Google দিয়ে ঢোকা বা reset বন্ধ
const STAFF_PASSWORD_ONLY = "Staff accounts can only login with the password given by the admin";
const assertNotStaff = (user: Pick<User, "role">, message = STAFF_PASSWORD_ONLY) => {
    if (user.role === "STAFF") throw new ApiError(403, message);
};

const findByIdentifier = (identifier: string) =>
    prisma.user.findFirst({
        where: {
            ...(isEmail(identifier) ? { email: identifier } : { phone: identifier }),
            status: { not: "DELETED" },
        },
    });

// Login হলে এই device-এর জন্য database-এ নতুন session
const issueTokens = (user: Pick<User, "id" | "role">, client?: ClientInfo) => authSession.create(user, client);

// ভুল email/password বা block: সবসময় একই উত্তর, যেন বোঝা না যায় email-টা আছে কি না
const INVALID_LOGIN = "Invalid email or password";
// account না থাকলেও bcrypt চালানো হয়, যাতে উত্তরের সময় দেখে বোঝা না যায়
const DUMMY_HASH = bcrypt.hashSync(crypto.randomBytes(16).toString("hex"), SALT_ROUNDS);

// Admin panel-এর account (ADMIN/STAFF): নতুন browser-এ email OTP লাগে
const isPanelRole = (role: User["role"]) => role === "ADMIN" || role === "STAFF";

// Challenge password hash-এর সাথে বাঁধা: মাঝে password বদলালে পুরনো challenge অচল
const passwordStamp = (hash: string) => crypto.createHash("sha256").update(hash).digest("hex").slice(0, 16);

const assertActive = (status: string) => {
    if (status === "BLOCKED") throw new ApiError(403, "Your account is blocked. Please contact support");
};

const otpResponse = (identifier: string, sentTo: string, channel: "EMAIL" | "SMS", purpose: string, resendAfter: number) => ({
    identifier,
    sentTo,
    channel,
    purpose,
    resendAfter,
});

const register = async (payload: RegisterInput) => {
    const [emailOwner, phoneOwner] = await Promise.all([
        prisma.user.findUnique({ where: { email: payload.email }, select: { id: true, isVerified: true } }),
        prisma.user.findFirst({
            where: { phone: payload.phone, status: { not: "DELETED" } },
            select: { id: true },
        }),
    ]);

    if (emailOwner?.isVerified) throw new ApiError(409, "This email is already registered");
    if (phoneOwner && phoneOwner.id !== emailOwner?.id) throw new ApiError(409, "This mobile number is already registered");

    const hashed = await bcrypt.hash(payload.password, SALT_ROUNDS);
    let user: { id: string; email: string };

    if (emailOwner) {
        // যাচাই না হওয়া পুরনো রেজিস্ট্রেশন: তথ্য আপডেট করে আবার OTP
        user = await prisma.user.update({
            where: { id: emailOwner.id },
            data: { name: payload.name, phone: payload.phone, password: hashed, status: "ACTIVE" },
            select: { id: true, email: true },
        });
    } else {
        user = await prisma.user.create({
            data: {
                name: payload.name,
                email: payload.email,
                phone: payload.phone,
                password: hashed,
                ...(payload.address
                    ? {
                          addresses: {
                              create: { name: payload.name, phone: payload.phone, addressLine: payload.address, isDefault: true },
                          },
                      }
                    : {}),
            },
            select: { id: true, email: true },
        });
    }

    const { resendAfter } = await otpHelper.issue(user, "REGISTER", "EMAIL");
    return otpResponse(user.email, maskEmail(user.email), "EMAIL", "REGISTER", resendAfter);
};

const verifyOtp = async (payload: VerifyOtpInput, client?: ClientInfo) => {
    const user = await findByIdentifier(payload.identifier);
    if (!user) throw new ApiError(400, "Invalid code");
    assertActive(user.status);

    if (payload.purpose === "REGISTER" && user.isVerified) throw new ApiError(400, "Account already verified. Please login");
    assertNotStaff(user);

    const { channel } = await otpHelper.verify(user.id, payload.purpose, payload.code);

    const updated = await prisma.user.update({
        where: { id: user.id },
        data: {
            ...(payload.purpose === "REGISTER" ? { isVerified: true } : {}),
            ...(channel === "SMS" ? { phoneVerified: true } : {}),
        },
        select: publicUserSelect,
    });

    return { user: await toSessionUser(updated), tokens: await issueTokens(updated, client) };
};

// Phone OTP login: SMS-এ কোড
const sendLoginOtp = async (phone: string) => {
    const user = await findByIdentifier(phone);
    if (!user) throw new ApiError(404, "No account found with this mobile number. Please register first");
    assertActive(user.status);
    assertNotStaff(user);

    const { resendAfter } = await otpHelper.issue(user, "LOGIN", "SMS");
    return otpResponse(phone, maskPhone(phone), "SMS", "LOGIN", resendAfter);
};

const resendOtp = async (payload: ResendOtpInput) => {
    const user = await findByIdentifier(payload.identifier);
    if (!user) throw new ApiError(404, "Account not found");
    assertActive(user.status);
    assertNotStaff(user);
    if (payload.purpose === "REGISTER" && user.isVerified) throw new ApiError(400, "Account already verified. Please login");

    const channel = payload.purpose === "LOGIN" ? "SMS" : "EMAIL";
    const { resendAfter } = await otpHelper.issue(user, payload.purpose, channel);
    const sentTo = channel === "SMS" ? maskPhone(user.phone ?? "") : maskEmail(user.email);
    return otpResponse(payload.identifier, sentTo, channel, payload.purpose, resendAfter);
};

// নতুন browser-এর OTP email-এ পাঠানো। ৬০ সেকেন্ডের মধ্যে আবার চাইলে নতুন কোড যায় না, বাকি সময় জানায়।
const sendDeviceOtp = async (user: Pick<User, "id" | "email">, strict: boolean) => {
    try {
        return (await otpHelper.issue(user, "DEVICE_LOGIN", "EMAIL")).resendAfter;
    } catch (error) {
        if (!strict && error instanceof ApiError && error.statusCode === 429) {
            return (error.data as { retryAfter?: number } | null)?.retryAfter ?? 0;
        }
        throw error;
    }
};

const deviceOtpResponse = (user: Pick<User, "id" | "email" | "password">, resendAfter: number) => ({
    requiresDeviceOtp: true as const,
    challenge: jwtHelper.createLoginChallenge({ userId: user.id, ph: passwordStamp(user.password ?? "") }),
    otp: otpResponse(maskEmail(user.email), maskEmail(user.email), "EMAIL", "DEVICE_LOGIN", resendAfter),
});

// ১) password ঠিক কি না আর account block কি না। ২) panel account আর অচেনা browser হলে email OTP।
const login = async (payload: LoginInput, client?: ClientInfo, deviceToken?: string) => {
    const user = await findByIdentifier(payload.identifier);
    const ok = await bcrypt.compare(payload.password, user?.password ?? DUMMY_HASH);
    if (!user || !user.password || !ok || user.status !== "ACTIVE") throw new ApiError(401, INVALID_LOGIN);

    // email যাচাই হয়নি: নতুন OTP পাঠিয়ে OTP page-এ পাঠাও
    if (!user.isVerified) {
        let resendAfter = 0;
        try {
            resendAfter = (await otpHelper.issue(user, "REGISTER", "EMAIL")).resendAfter;
        } catch (error) {
            if (!(error instanceof ApiError && error.statusCode === 429)) throw error;
        }
        return {
            requiresVerification: true as const,
            otp: otpResponse(user.email, maskEmail(user.email), "EMAIL", "REGISTER", resendAfter),
        };
    }

    // ১৮০ দিনের মধ্যে এই browser-এ OTP দিয়ে ঢুকেছে: সরাসরি login
    if (isPanelRole(user.role) && !(await authSession.isTrustedDevice(user.id, deviceToken))) {
        return deviceOtpResponse(user, await sendDeviceOtp(user, false));
    }

    return { requiresVerification: false as const, user: await toSessionUser(user), tokens: await issueTokens(user, client) };
};

// challenge (password ঠিক হওয়ার প্রমাণ) থেকে user; মেয়াদ শেষ বা password বদলালে আবার login
const userFromChallenge = async (challenge: string) => {
    let payload;
    try {
        payload = jwtHelper.verifyLoginChallenge(challenge);
    } catch {
        throw new ApiError(401, "Login expired. Please enter your email and password again");
    }
    const user = await prisma.user.findUnique({ where: { id: payload.userId } });
    if (!user || user.status !== "ACTIVE" || !user.password || passwordStamp(user.password) !== payload.ph) {
        throw new ApiError(401, "Login expired. Please enter your email and password again");
    }
    return user;
};

// নতুন browser-এর OTP ঠিক হলে: browser ১৮০ দিনের জন্য চেনা + session
const verifyDeviceOtp = async (payload: DeviceOtpInput, client?: ClientInfo, deviceToken?: string) => {
    const user = await userFromChallenge(payload.challenge);
    await otpHelper.verify(user.id, "DEVICE_LOGIN", payload.code);

    const device = await authSession.trustDevice(user.id, client, deviceToken);
    return { user: await toSessionUser(user), tokens: await issueTokens(user, client), device };
};

const resendDeviceOtp = async (challenge: string) => {
    const user = await userFromChallenge(challenge);
    const resendAfter = await sendDeviceOtp(user, true);
    return otpResponse(maskEmail(user.email), maskEmail(user.email), "EMAIL", "DEVICE_LOGIN", resendAfter);
};

// Google Identity Services থেকে আসা ID token যাচাই করে login/registration
const googleLogin = async (credential: string, client?: ClientInfo) => {
    const googleClientId = (await integrationConfig()).googleClientId;
    if (!googleClientId) throw new ApiError(500, "Google login is not configured");

    let payload;
    try {
        const ticket = await googleClient.verifyIdToken({ idToken: credential, audience: googleClientId });
        payload = ticket.getPayload();
    } catch {
        throw new ApiError(401, "Google sign-in failed. Please try again");
    }
    if (!payload?.email || !payload.email_verified || !payload.sub) {
        throw new ApiError(401, "Your Google email is not verified");
    }

    const email = payload.email.toLowerCase();
    const existing = await prisma.user.findFirst({
        where: { OR: [{ googleId: payload.sub }, { email }], status: { not: "DELETED" } },
    });

    if (existing) {
        assertActive(existing.status);
        assertNotStaff(existing);
    }

    const user = existing
        ? await prisma.user.update({
              where: { id: existing.id },
              data: {
                  googleId: payload.sub,
                  isVerified: true,
                  ...(!existing.avatar && payload.picture ? { avatar: payload.picture } : {}),
              },
          })
        : await prisma.user.create({
              data: {
                  name: payload.name || email.split("@")[0],
                  email,
                  googleId: payload.sub,
                  isVerified: true,
                  avatar: payload.picture ?? null,
              },
          });

    return { user: await toSessionUser(user), tokens: await issueTokens(user, client), isNew: !existing };
};

const refresh = (token: string | undefined, client?: ClientInfo) => authSession.refresh(token, client);

// শুধু এই device-এর session মোছে; অন্য device-এ login থাকে
const logout = (refreshToken?: string, accessToken?: string) => authSession.revoke(authSession.sessionIdFromTokens(refreshToken, accessToken));

const me = async (userId: string) => {
    const user = await prisma.user.findFirst({ where: { id: userId, status: "ACTIVE" }, select: publicUserSelect });
    if (!user) throw new ApiError(401, "Session expired");
    return toSessionUser(user);
};

// Reset code সবসময় email-এ যায় (Google user-ও এভাবে password সেট করতে পারে)
const forgotPassword = async (identifier: string) => {
    const user = await findByIdentifier(identifier);
    if (!user) throw new ApiError(404, "No account found");
    assertActive(user.status);
    assertNotStaff(user, "Staff passwords can only be changed by the admin");

    const { resendAfter } = await otpHelper.issue(user, "RESET_PASSWORD", "EMAIL");
    return otpResponse(identifier, maskEmail(user.email), "EMAIL", "RESET_PASSWORD", resendAfter);
};

const resetPassword = async (payload: ResetPasswordInput) => {
    const user = await findByIdentifier(payload.identifier);
    if (!user) throw new ApiError(400, "Invalid code");
    assertActive(user.status);
    assertNotStaff(user, "Staff passwords can only be changed by the admin");

    await otpHelper.verify(user.id, "RESET_PASSWORD", payload.code);

    // email-এ কোড পেয়েছে মানে email-ও যাচাই হলো; সব device থেকে logout
    await prisma.user.update({
        where: { id: user.id },
        data: {
            password: await bcrypt.hash(payload.password, SALT_ROUNDS),
            isVerified: true,
            tokenVersion: { increment: 1 },
        },
    });
    await authSession.revokeAll(user.id);
    return null;
};

export const authService = {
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
