import { prisma } from "../../shared/prisma";
import { env } from "../../config/env";
import { mailer } from "../../utils/mailer";
import { emailLogoImg, LOGO_SRC } from "../../utils/emailLogo";
import type { OrderStatus } from "@prisma/client";
import { EMAIL_DEFAULTS } from "./email.defaults";

export type OrderEmailKind = "PLACED" | "DELIVERED";

// Admin panel থেকে বানানো ডিজাইন (IntegrationSetting-এ রাখা)
export type OrderEmailTemplate = {
    subject: string;
    body: string;
    showItems: boolean;
    color: string;
    footer: string;
};

export type OrderEmailData = {
    orderNumber: string;
    total: number;
    subtotal: number;
    deliveryFee: number;
    discount: number;
    paymentMethod: string;
    createdAt: Date;
    customer: { name: string; phone: string; address: string; district: string; thana?: string | null };
    items: { name: string; variantLabel?: string | null; price: number; quantity: number; image?: string | null }[];
};

const PAYMENT: Record<string, string> = {
    COD: "Cash on Delivery",
    ONLINE: "Online payment",
    BKASH_PERSONAL: "bKash Cash Out",
    NAGAD_PERSONAL: "Nagad Cash Out",
    BKASH: "bKash",
    NAGAD: "Nagad",
};

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const tk = (n: number) => `Tk ${Math.round(n).toLocaleString("en-US")}`;
const site = () => (env.frontendUrl || "https://bgp.com.bd").replace(/\/+$/, "");
const safeColor = (c: string) => (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(c) ? c : "#8457a4");

export const EMAIL_TAGS = ["{name}", "{order}", "{total}", "{track}", "{phone}", "{address}", "{payment}", "{date}"] as const;

const tagValues = (o: OrderEmailData): Record<string, string> => ({
    "{name}": o.customer.name.trim().split(/\s+/)[0] ?? "",
    "{order}": o.orderNumber,
    "{total}": Math.round(o.total).toLocaleString("en-US"),
    "{track}": `${site()}/track-order?order=${o.orderNumber}`,
    "{phone}": o.customer.phone,
    "{address}": [o.customer.address, o.customer.thana, o.customer.district].filter(Boolean).join(", "),
    "{payment}": PAYMENT[o.paymentMethod] ?? o.paymentMethod,
    "{date}": o.createdAt.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Dhaka" }),
});

const fill = (text: string, values: Record<string, string>) => Object.entries(values).reduce((s, [k, v]) => s.replaceAll(k, v), text);

// Admin-এর লেখা plain text: HTML escape, নতুন লাইন <br>, link হলে clickable
const bodyHtml = (text: string, color: string) =>
    esc(text)
        .replace(/https?:\/\/[^\s<]+/g, (url) => `<a href="${url}" style="color:${color};word-break:break-all">${url}</a>`)
        .replace(/\r?\n/g, "<br>");

const itemsHtml = (o: OrderEmailData) => {
    const rows = o.items
        .map(
            (i) => `<tr>
                <td style="padding:8px 0;border-bottom:1px solid #eee;color:#333">${esc(i.name)}${i.variantLabel ? `<br><span style="color:#888;font-size:12px">${esc(i.variantLabel)}</span>` : ""}</td>
                <td style="padding:8px 0;border-bottom:1px solid #eee;color:#555;text-align:center;white-space:nowrap">× ${i.quantity}</td>
                <td style="padding:8px 0;border-bottom:1px solid #eee;color:#333;text-align:right;white-space:nowrap">${tk(i.price * i.quantity)}</td>
            </tr>`,
        )
        .join("");
    const line = (label: string, value: string, bold = false) =>
        `<tr><td colspan="2" style="padding:4px 0;color:#555;${bold ? "font-weight:bold;color:#222" : ""}">${label}</td><td style="padding:4px 0;text-align:right;${bold ? "font-weight:bold;color:#222" : "color:#333"}">${value}</td></tr>`;
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px;margin:20px 0 4px">
        ${rows}
        ${line("Subtotal", tk(o.subtotal))}
        ${line("Delivery", tk(o.deliveryFee))}
        ${o.discount > 0 ? line("Discount", `- ${tk(o.discount)}`) : ""}
        ${line("Total", tk(o.total), true)}
    </table>`;
};

// Email-এর পুরো HTML (admin-এর preview আর আসল email একই জিনিস)
export const renderOrderEmail = (t: OrderEmailTemplate, o: OrderEmailData, logo: string) => {
    const color = safeColor(t.color);
    const values = tagValues(o);
    const subject = fill(t.subject, values).replace(/\s+/g, " ").trim();
    const text = fill(t.body, values).trim();
    const html = `<!DOCTYPE html><html><body style="margin:0;padding:0;background:#f4f4f6">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f6;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:12px;overflow:hidden;font-family:Arial,Helvetica,sans-serif">
    <tr><td style="background:#fff;border-bottom:4px solid ${color};padding:18px 24px;text-align:center">${emailLogoImg(logo)}</td></tr>
    <tr><td style="padding:24px;font-size:15px;line-height:1.6;color:#333">
        ${bodyHtml(text, color)}
        ${t.showItems ? itemsHtml(o) : ""}
        <div style="text-align:center;margin-top:24px">
            <a href="${esc(values["{track}"])}" style="display:inline-block;background:${color};color:#fff;text-decoration:none;padding:10px 22px;border-radius:8px;font-weight:bold;font-size:14px">Track order ${esc(o.orderNumber)}</a>
        </div>
    </td></tr>
    ${t.footer.trim() ? `<tr><td style="padding:16px 24px;border-top:1px solid #eee;text-align:center;font-size:12px;color:#888">${bodyHtml(t.footer.trim(), color)}</td></tr>` : ""}
</table></td></tr></table></body></html>`;
    return { subject, html, text };
};

// Prisma default-এ লেখা "\\n" আসল নতুন লাইন বানাই
export const nl = (v: string) => v.replace(/\\n/g, "\n");

// Server চালু হলে একবার: আগের setting-এ email-এর field না থাকলে default বসাই, পুরনো order-এ emailSent = []
export const ensureOrderEmailDefaults = async () => {
    try {
        await prisma.$runCommandRaw({
            update: "integration_settings",
            updates: Object.entries(EMAIL_DEFAULTS).map(([k, v]) => ({ q: { [k]: { $exists: false } }, u: { $set: { [k]: v } }, multi: true })),
        });
        await prisma.$runCommandRaw({ update: "orders", updates: [{ q: { emailSent: { $exists: false } }, u: { $set: { emailSent: [] } }, multi: true }] });
    } catch (error) {
        console.error("[Email] could not set email defaults:", error instanceof Error ? error.message : error);
    }
};

type Setting = Partial<NonNullable<Awaited<ReturnType<typeof prisma.integrationSetting.findUnique>>>>;
export const templateFor = (raw: Setting, kind: OrderEmailKind): OrderEmailTemplate & { on: boolean } => {
    const s = { ...EMAIL_DEFAULTS, ...Object.fromEntries(Object.entries(raw).filter(([, v]) => v !== undefined && v !== null)) } as typeof EMAIL_DEFAULTS;
    return kind === "PLACED"
        ? { on: s.emailOnPlaced, subject: s.emailPlacedSubject, body: nl(s.emailPlacedBody), showItems: s.emailPlacedItems, color: s.emailColor, footer: s.emailFooter }
        : { on: s.emailOnDelivered, subject: s.emailDeliveredSubject, body: nl(s.emailDeliveredBody), showItems: s.emailDeliveredItems, color: s.emailColor, footer: s.emailFooter };
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Order-এর history-তে লিখে রাখি, যাতে admin order খুলেই দেখে email গেল কিনা (বা কেন গেল না)
const logToOrder = async (orderId: string, status: OrderStatus, note: string) => {
    await prisma.order.update({ where: { id: orderId }, data: { history: { push: { status, note: note.slice(0, 300), by: "System", at: new Date() } } } }).catch(() => undefined);
};

// Order-এর অটো Email। কখনো error ছোড়ে না; প্রতিটা ধরন একবারই যায়
const notify = async (orderId: string, kind: OrderEmailKind) => {
    const label = kind === "PLACED" ? "Order placed email" : "Delivered email";
    let status: OrderStatus | null = null;
    try {
        const s = (await prisma.integrationSetting.findUnique({ where: { key: "main" } })) ?? {};
        const t = templateFor(s, kind);
        if (!t.on) return console.log(`[Email] ${label} is turned off in Integrations`);
        if (!t.subject.trim() || !t.body.trim()) return console.warn(`[Email] ${label} has no subject or text`);
        const order = await prisma.order.findUnique({ where: { id: orderId }, include: { user: { select: { email: true } } } });
        if (!order) return;
        status = order.status;
        if ((order.emailSent ?? []).includes(kind)) return;
        // যিনি কিনেছেন: billing-এর email, নাহলে checkout-এর email, নাহলে account-এর email
        const to = [order.billing?.email, order.customer.email, order.user?.email].map((e) => e?.trim()).find((e) => e && EMAIL_RE.test(e));
        if (!to) {
            console.log(`[Email] ${label} not sent for ${order.orderNumber}: customer has no email`);
            return logToOrder(orderId, order.status, `${label} not sent: customer has no email`);
        }
        const claimed = await prisma.order.updateMany({ where: { id: orderId, NOT: { emailSent: { has: kind } } }, data: { emailSent: { push: kind } } });
        if (!claimed.count) return;
        const { subject, html, text } = renderOrderEmail(t, { ...order, customer: { ...order.customer, name: order.billing?.name ?? order.customer.name } }, LOGO_SRC);
        try {
            await mailer.sendMail({ to, subject, html, text });
        } catch (error) {
            // ব্যর্থ হলে আবার পাঠানো যায় এমন রাখি
            await prisma.order.update({ where: { id: orderId }, data: { emailSent: { set: (order.emailSent ?? []).filter((k) => k !== kind) } } }).catch(() => undefined);
            throw error;
        }
        console.log(`[Email] ${label} sent for ${order.orderNumber} to ${to}`);
        await logToOrder(orderId, order.status, `${label} sent to ${to}`);
    } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        console.error(`[Email] ${label} failed:`, msg);
        if (status) await logToOrder(orderId, status, `${label} failed: ${msg}`);
    }
};

export const SAMPLE_ORDER: OrderEmailData = {
    orderNumber: "BGP2701024",
    total: 1930,
    subtotal: 1850,
    deliveryFee: 80,
    discount: 0,
    paymentMethod: "COD",
    createdAt: new Date(),
    customer: { name: "Rahim Uddin", phone: "01712345678", address: "House 12, Road 5", district: "Dhaka", thana: "Dhanmondi" },
    items: [
        { name: "Custom Name Mug", variantLabel: "White / 11oz", price: 650, quantity: 1 },
        { name: "Photo Frame", variantLabel: null, price: 600, quantity: 2 },
    ],
};

export const orderEmail = { notify };
