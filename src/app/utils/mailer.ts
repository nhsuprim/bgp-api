import nodemailer from "nodemailer";
import { integrationConfig } from "../modules/Integration/integration.services";
import { emailLogo, emailLogoImg, LOGO_SRC } from "./emailLogo";

// Admin panel-এ SMTP বসানো থাকলে সেটা, নাহলে .env। Config বদলালে নতুন transporter
let current: { key: string; transporter: ReturnType<typeof nodemailer.createTransport>; from: string } | null = null;
const getTransport = async () => {
    const smtp = (await integrationConfig()).smtp;
    const key = JSON.stringify([smtp.host, smtp.port, smtp.secure, smtp.user, smtp.pass]);
    if (!current || current.key !== key) {
        current = {
            key,
            from: smtp.from,
            transporter: nodemailer.createTransport({ host: smtp.host, port: smtp.port, secure: smtp.secure, auth: { user: smtp.user, pass: smtp.pass } }),
        };
    }
    current.from = smtp.from;
    return current;
};

const purposeText: Record<string, string> = {
    REGISTER: "আপনার অ্যাকাউন্ট যাচাই করতে",
    LOGIN: "লগইন করতে",
    RESET_PASSWORD: "পাসওয়ার্ড রিসেট করতে",
    DEVICE_LOGIN: "নতুন browser বা device থেকে লগইন করতে",
};

const sendOtpEmail = async (to: string, code: string, purpose: string, minutes: number) => {
    const reason = purposeText[purpose] ?? "যাচাই করতে";
    const { transporter, from } = await getTransport();
    await transporter.sendMail({
        from,
        to,
        attachments: [await emailLogo()],
        subject: `bgp.com.bd OTP: ${code}`,
        text: `${reason} এই কোডটি ব্যবহার করুন: ${code}\nকোডটি ${minutes} মিনিট পর্যন্ত কার্যকর। কাউকে শেয়ার করবেন না।`,
        html: `
        <div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px;border:1px solid #eee;border-radius:12px">
            <div style="text-align:center;border-bottom:4px solid #8457a4;padding-bottom:16px;margin-bottom:16px">${emailLogoImg(LOGO_SRC)}</div>
            <p style="color:#444">${reason} নিচের কোডটি ব্যবহার করুন:</p>
            <p style="font-size:32px;letter-spacing:8px;font-weight:bold;color:#8457a4;margin:16px 0">${code}</p>
            <p style="color:#888;font-size:13px">কোডটি ${minutes} মিনিট পর্যন্ত কার্যকর। কাউকে শেয়ার করবেন না।</p>
        </div>`,
    });
};

const sendTestEmail = async (to: string) => {
    const { transporter, from } = await getTransport();
    const text = "Email setup ঠিক আছে। এই ঠিকানা থেকে OTP যাবে।";
    await transporter.sendMail({
        from,
        to,
        subject: "bgp.com.bd test email",
        text,
        html: `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px;text-align:center">${emailLogoImg(LOGO_SRC)}<p style="color:#444">${text}</p></div>`,
        attachments: [await emailLogo()],
    });
};

// যেকোনো email (order-এর অটো email ইত্যাদি)। SMTP বসানো না থাকলে error
const sendMail = async (mail: { to: string; subject: string; html: string; text: string }) => {
    if (!(await integrationConfig()).smtp.host) throw new Error("Email (SMTP) is not set up yet");
    const { transporter, from } = await getTransport();
    await transporter.sendMail({ from, attachments: [await emailLogo()], ...mail });
};

export const mailer = { sendOtpEmail, sendTestEmail, sendMail };
