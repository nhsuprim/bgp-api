import { prisma } from "../../shared/prisma";
import { env } from "../../config/env";
import { smsSender } from "../../utils/sms";

export type OrderSmsKind = "PLACED" | "CONFIRMED" | "DELIVERED";

// Admin-এর লেখায় {name} {order} {total} {track} বসানো
export const fillOrderSms = (text: string, o: { orderNumber: string; total: number; customer: { name: string } }) => {
    const site = (env.frontendUrl || "https://bgp.com.bd").replace(/\/+$/, "");
    return text
        .replaceAll("{name}", o.customer.name.trim().split(/\s+/)[0] ?? "")
        .replaceAll("{order}", o.orderNumber)
        .replaceAll("{total}", Math.round(o.total).toLocaleString("en-US"))
        .replaceAll("{track}", `${site}/track-order?order=${o.orderNumber}`)
        .trim();
};

const SETTING: Record<OrderSmsKind, { on: "smsOnPlaced" | "smsOnConfirmed" | "smsOnDelivered"; text: "smsPlacedText" | "smsConfirmedText" | "smsDeliveredText" }> = {
    PLACED: { on: "smsOnPlaced", text: "smsPlacedText" },
    CONFIRMED: { on: "smsOnConfirmed", text: "smsConfirmedText" },
    DELIVERED: { on: "smsOnDelivered", text: "smsDeliveredText" },
};

// Order-এর অটো SMS। কখনো error ছোড়ে না (order-এর কাজ আটকায় না); প্রতিটা ধরন একবারই যায়
const notify = async (orderId: string, kind: OrderSmsKind) => {
    try {
        const s = await prisma.integrationSetting.findUnique({ where: { key: "main" } });
        if (!s || !s[SETTING[kind].on] || !s[SETTING[kind].text].trim()) return;
        // আগে দাবি করে নিই, তারপর পাঠাই: একসাথে দুবার ডাকলেও একটাই যায়
        const order = await prisma.order.findUnique({ where: { id: orderId }, select: { orderNumber: true, total: true, customer: true, billing: true, smsSent: true } });
        if (!order || order.smsSent.includes(kind)) return;
        const claimed = await prisma.order.updateMany({ where: { id: orderId, NOT: { smsSent: { has: kind } } }, data: { smsSent: { push: kind } } });
        if (!claimed.count) return;
        // যিনি কিনেছেন তাকে (অন্য ঠিকানায় পাঠালে billing-এর নম্বর)
        const to = order.billing?.phone ?? order.customer.phone;
        await smsSender.notify(to, fillOrderSms(s[SETTING[kind].text], { ...order, customer: { name: order.billing?.name ?? order.customer.name } }));
    } catch (error) {
        console.error(`[SMS] order ${kind} failed:`, error instanceof Error ? error.message : error);
    }
};

export const orderSms = { notify };
