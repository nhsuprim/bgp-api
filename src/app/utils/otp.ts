import crypto from "crypto";
import { OtpChannel, OtpPurpose } from "@prisma/client";
import { prisma } from "../shared/prisma";
import { env } from "../config/env";
import { ApiError } from "../helpers/ApiError";
import { mailer } from "./mailer";
import { smsSender } from "./sms";

const hashCode = (code: string) => crypto.createHash("sha256").update(code).digest("hex");

const generateCode = () => crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");

type OtpUser = { id: string; email: string; phone?: string | null };

// নতুন OTP বানিয়ে email বা SMS-এ পাঠায়। resend cooldown চেক করে।
const issue = async (user: OtpUser, purpose: OtpPurpose, channel: OtpChannel = "EMAIL") => {
    if (channel === "SMS" && !user.phone) throw new ApiError(400, "No mobile number on this account");

    const last = await prisma.otp.findFirst({
        where: { userId: user.id, purpose },
        orderBy: { createdAt: "desc" },
        select: { createdAt: true },
    });

    if (last) {
        const elapsed = (Date.now() - last.createdAt.getTime()) / 1000;
        if (elapsed < env.otp.resendSeconds) {
            const wait = Math.ceil(env.otp.resendSeconds - elapsed);
            throw new ApiError(429, `Please wait ${wait}s before requesting a new code`, { retryAfter: wait });
        }
    }

    const code = generateCode();
    await prisma.otp.deleteMany({ where: { userId: user.id, purpose } });
    await prisma.otp.create({
        data: {
            userId: user.id,
            purpose,
            channel,
            codeHash: hashCode(code),
            expiresAt: new Date(Date.now() + env.otp.expiresMinutes * 60 * 1000),
        },
    });

    if (channel === "SMS") {
        await smsSender.send(user.phone!, `bgp.com.bd OTP: ${code}. Valid for ${env.otp.expiresMinutes} minutes. Do not share.`);
    } else {
        await mailer.sendOtpEmail(user.email, code, purpose, env.otp.expiresMinutes);
    }
    return { resendAfter: env.otp.resendSeconds };
};

// সঠিক হলে OTP মুছে দেয়, ভুল হলে attempts বাড়ায় (৫ বার ভুলে বাতিল)। কোন channel-এ গিয়েছিল তা ফেরত দেয়।
const verify = async (userId: string, purpose: OtpPurpose, code: string) => {
    const otp = await prisma.otp.findFirst({
        where: { userId, purpose },
        orderBy: { createdAt: "desc" },
    });

    if (!otp) throw new ApiError(400, "No active code found. Please request a new one");
    if (otp.expiresAt < new Date()) throw new ApiError(400, "Code expired. Please request a new one");
    if (otp.attempts >= env.otp.maxAttempts) throw new ApiError(429, "Too many wrong attempts. Please request a new code");

    const a = Buffer.from(hashCode(code));
    const b = Buffer.from(otp.codeHash);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        const { attempts } = await prisma.otp.update({ where: { id: otp.id }, data: { attempts: { increment: 1 } }, select: { attempts: true } });
        // শেষ সুযোগও ভুল হলে কোডটা বাতিল (record থাকে, যাতে নতুন কোডের ৬০ সেকেন্ড অপেক্ষা ঠিক থাকে)
        if (attempts >= env.otp.maxAttempts) throw new ApiError(429, "Too many wrong attempts. This code is cancelled, please request a new one");
        const left = env.otp.maxAttempts - attempts;
        throw new ApiError(400, `Invalid code. ${left} attempt${left === 1 ? "" : "s"} left`, { attemptsLeft: left });
    }

    await prisma.otp.deleteMany({ where: { userId, purpose } });
    return { channel: otp.channel };
};

export const otpHelper = { issue, verify };
