import crypto from "crypto";
import { CourierPayoutStatus, Order, Prisma } from "@prisma/client";
import { prisma } from "../../shared/prisma";
import { ApiError } from "../../helpers/ApiError";
import { orderService } from "../Order/order.services";
import { courierApi } from "./courier.providers";
import { COURIER_NAMES, enabledProviders, getCourierRow } from "./courier.settings";
import { ApiProvider, CourierSendInput, PayoutQuery, ShipmentUpdateInput } from "./courier.validation";
import { Tracked } from "./courier.providers";
import { classify, num, statusLabel, str } from "./courier.status";

// Order-এর পাশে "Send to courier" dialog-এর জন্য: কোন courier চালু আছে
const options = async () => {
    const r = await getCourierRow();
    return {
        providers: enabledProviders(r).map((p) => ({ id: p, name: COURIER_NAMES[p] })),
        manualCouriers: r.manualCouriers,
        defaultProvider: r.defaultProvider,
        defaultWeight: r.pathaoItemWeight,
    };
};

const send = async (id: string, input: CourierSendInput, by: string) => {
    const order = await prisma.order.findUnique({ where: { id } });
    if (!order) throw new ApiError(404, "Order not found");
    if (order.shipment) throw new ApiError(400, `Already sent to ${order.shipment.courierName}`);
    if (order.status !== "CONFIRMED" && order.status !== "PROCESSING") throw new ApiError(400, "Confirm the order first, then send it to the courier");

    // অগ্রিম নেওয়া থাকলে courier শুধু বাকিটা তোলে
    const due = order.paymentStatus === "PAID" ? 0 : Math.max(0, order.total - order.advancePaid);
    const codAmount = input.codAmount ?? due;
    const c = order.customer;
    const address = [c.address, c.thana, c.district].filter(Boolean).join(", ");
    const itemCount = order.items.reduce((s, l) => s + l.quantity, 0);

    let shipment;
    if (input.provider === "OTHER") {
        const m = input.manual!;
        const r = await getCourierRow();
        const template = m.trackingUrl ?? r.manualCouriers.find((x) => x.name.toLowerCase() === m.name.toLowerCase())?.trackingUrl ?? null;
        shipment = {
            provider: "OTHER" as const,
            courierName: m.name,
            consignmentId: m.trackingCode,
            trackingCode: m.trackingCode,
            trackingUrl: template ? (template.includes("{code}") ? template.replace("{code}", encodeURIComponent(m.trackingCode)) : template) : null,
            codAmount,
            status: "sent",
            deliveryFee: null,
            autoSync: true,
            events: [{ status: "sent", message: null, source: "admin", at: new Date() }],
            sentAt: new Date(),
            checkedAt: null,
        };
    } else {
        const created = await courierApi.create(input.provider, {
            invoice: order.orderNumber,
            name: c.name,
            phone: c.phone,
            address,
            district: c.district,
            codAmount,
            value: order.total,
            itemCount,
            description: order.items
                .map((l) => `${l.name}${l.variantLabel ? ` (${l.variantLabel})` : ""} x${l.quantity}`)
                .join(", ")
                .slice(0, 250),
            note: input.note ?? "",
            weight: input.weight,
            redxArea: input.redxAreaId && input.redxAreaName ? { id: input.redxAreaId, name: input.redxAreaName } : undefined,
        });
        shipment = {
            provider: input.provider,
            courierName: COURIER_NAMES[input.provider],
            ...created,
            codAmount,
            autoSync: true,
            events: [{ status: created.status ?? "sent", message: null, source: "admin", at: new Date() }],
            sentAt: new Date(),
            checkedAt: null,
        };
    }

    // courier-এ চলে গেছে, তাই order-ও Shipped
    const res = await prisma.order.updateMany({
        where: { id, status: order.status, shipment: { isSet: false } },
        data: {
            shipment: { set: shipment },
            status: "SHIPPED",
            courier: shipment.courierName,
            trackingCode: shipment.trackingCode,
            history: {
                push: {
                    status: "SHIPPED",
                    note: `Sent to ${shipment.courierName}${shipment.trackingCode ? ` (${shipment.trackingCode})` : ""}. Collect ৳${codAmount}`,
                    by,
                    at: new Date(),
                },
            },
        },
    });
    if (!res.count) throw new ApiError(409, `Order was just updated. It may already be sent. Please reload (courier id ${shipment.consignmentId})`);
    return orderService.getByIdForAdmin(id);
};

type Shipment = NonNullable<Order["shipment"]>;
type Source = "webhook" | "poll" | "admin";
const MAX_EVENTS = 40;

// নতুন খবর এলে event তালিকায় যোগ (একই status আর message বারবার নয়)
const withEvent = (s: Shipment, status: string, message: string | null | undefined, source: Source) => {
    const last = s.events.at(-1);
    if (last && last.status === status && (last.message ?? null) === (message ?? null)) return s.events;
    return [...s.events, { status, message: message ?? null, source, at: new Date() }].slice(-MAX_EVENTS);
};

// Courier থেকে আসা খবর (webhook বা ঘণ্টায় খোঁজ) order-এ বসানো। সব পথ এটা দিয়েই যায়।
const apply = async (orderId: string, upd: Tracked & { payoutAmount?: number | null; payoutAt?: Date | null }, source: Source, by = "Courier") => {
    const order = await prisma.order.findUnique({ where: { id: orderId } });
    if (!order?.shipment) return null;
    const settings = await getCourierRow();
    const s = order.shipment;
    const status = upd.status || s.status || "sent";
    const outcome = classify(status);
    const now = new Date();

    const next: Shipment = {
        ...s,
        status,
        message: upd.message ?? s.message,
        deliveryFee: upd.deliveryFee ?? s.deliveryFee,
        collectedAmount: upd.collectedAmount ?? s.collectedAmount,
        events: withEvent(s, status, upd.message, source),
        checkedAt: now,
    };

    if (outcome === "delivered" || outcome === "partial") {
        next.deliveredAt = s.deliveredAt ?? now;
        if (next.collectedAmount == null && outcome === "delivered") next.collectedAmount = s.codAmount;
        if (!next.payoutStatus) next.payoutStatus = (next.collectedAmount ?? 0) > 0 ? "PENDING" : "NONE";
    }
    if (outcome === "returned") {
        next.returnedAt = s.returnedAt ?? now;
        if (!next.payoutStatus) next.payoutStatus = "NONE";
    }
    // Courier টাকা দিয়ে দিয়েছে (Pathao invoice, Steadfast payment)
    if (upd.payoutRef && settings.autoPayout && next.payoutStatus !== "PAID") {
        next.payoutStatus = "PAID";
        next.payoutRef = upd.payoutRef;
        next.payoutAt = upd.payoutAt ?? now;
        next.payoutAmount = upd.payoutAmount ?? Math.max(0, (next.collectedAmount ?? s.codAmount) - (next.deliveryFee ?? 0));
        next.events = withEvent({ ...next }, "payout_received", `Payment ${upd.payoutRef}`, source);
    }

    await prisma.order.update({ where: { id: orderId }, data: { shipment: { set: next } } });

    // Order-এর status: admin auto বন্ধ না করলে
    if (s.autoSync) {
        if ((outcome === "delivered" || outcome === "partial") && settings.autoDeliver && order.status === "SHIPPED") {
            const note = outcome === "partial" ? `${s.courierName}: partly delivered, collected ৳${next.collectedAmount ?? 0}` : `${s.courierName} marked it delivered`;
            await orderService.systemSetStatus(orderId, "DELIVERED", note, by);
        }
        if (outcome === "returned" && settings.autoReturn && (order.status === "SHIPPED" || order.status === "DELIVERED")) {
            await orderService.systemSetStatus(orderId, "RETURNED", `${s.courierName}: ${statusLabel(status)}`, by);
        }
    }
    return next;
};

// courier থেকে এখনকার অবস্থা আনা
const refresh = async (id: string, by = "Courier") => {
    const order = await prisma.order.findUnique({ where: { id } });
    if (!order?.shipment) throw new ApiError(400, "This order was not sent to a courier");
    const s = order.shipment;
    if (s.provider === "OTHER") throw new ApiError(400, `${s.courierName} has no API. Update the status by hand`);
    const tracked = await courierApi.status(s.provider as ApiProvider, s.consignmentId);
    await apply(id, tracked, by === "Courier" ? "poll" : "admin", by);
    return orderService.getByIdForAdmin(id);
};

const redxAreas = (district: string) => courierApi.redxAreas(district);

// ---------- Webhook ----------

type Hook = {
    consignmentId: string | null;
    invoice: string | null;
    status: string | null;
    message: string | null;
    deliveryFee: number | null;
    collectedAmount: number | null;
    payoutRef: string | null;
};

// প্রতিটা courier-এর body আলাদা; যেকোনো নামে আসা মান খুঁজে নিই
const parseHook = (provider: ApiProvider, body: Record<string, unknown>): Hook => {
    const b = (body.data && typeof body.data === "object" ? { ...body, ...(body.data as Record<string, unknown>) } : body) as Record<string, unknown>;
    const event = str(b.event) ?? str(b.notification_type);
    let status = str(b.status) ?? str(b.delivery_status) ?? str(b.order_status) ?? str(b.transfer_status);
    let payoutRef: string | null = null;
    if (provider === "PATHAO" && event) {
        // "order.paid" কোনো status না, শুধু টাকা পাওয়ার খবর
        if (/paid$/i.test(event) && !/return/i.test(event)) payoutRef = str(b.invoice_id) ?? "paid";
        else status = event.replace(/^order\./i, "");
    }
    const collected = num(b.collected_amount) ?? (provider === "STEADFAST" ? num(b.cod_amount) : null);
    return {
        consignmentId: str(b.consignment_id) ?? str(b.tracking_number) ?? str(b.tracking_id) ?? str(b.tracking_code) ?? str(b.cid),
        invoice: str(b.invoice) ?? str(b.merchant_order_id) ?? str(b.invoice_number) ?? str(b.merchant_invoice_id) ?? str(b.merchantOrderReference),
        status,
        message: str(b.tracking_message) ?? str(b.message_en) ?? str(b.message) ?? str(b.reason),
        deliveryFee: num(b.delivery_charge) ?? num(b.delivery_fee) ?? num(b.charge),
        collectedAmount: classify(status) === "active" ? null : collected,
        payoutRef,
    };
};

const safeEqual = (a: string, b: string) => {
    const x = Buffer.from(a);
    const y = Buffer.from(b);
    return x.length === y.length && crypto.timingSafeEqual(x, y);
};

// Courier-এর panel থেকে আসা খবর। URL-এর token না মিললে কিছুই হয় না।
const webhook = async (provider: ApiProvider, token: string, body: Record<string, unknown>) => {
    const settings = await getCourierRow();
    if (!settings.webhookToken || !safeEqual(token, settings.webhookToken)) throw new ApiError(401, "Invalid webhook link");
    const reply = { pathaoSecret: settings.pathaoWebhookSecret ?? "" };

    // Pathao প্রথমবার link যাচাই করে
    if (provider === "PATHAO" && str(body.event) === "webhook_integration") return { ...reply, handshake: true, matched: false };

    const hook = parseHook(provider, body);
    if (!hook.consignmentId && !hook.invoice) return { ...reply, handshake: false, matched: false };
    const order = await prisma.order.findFirst({
        where: {
            shipment: { is: { provider } },
            OR: [
                ...(hook.consignmentId ? [{ shipment: { is: { consignmentId: hook.consignmentId } } }, { trackingCode: hook.consignmentId }] : []),
                ...(hook.invoice ? [{ orderNumber: hook.invoice.toUpperCase() }] : []),
            ],
        },
        select: { id: true, shipment: true },
    });
    if (!order?.shipment) return { ...reply, handshake: false, matched: false };

    // Status বদলের খবর courier-এর API থেকে একবার মিলিয়ে নিই (পারলে)
    let status = hook.status;
    if (status && classify(status) !== "active") {
        try {
            const confirmed = await courierApi.status(provider, order.shipment.consignmentId);
            if (classify(confirmed.status) !== "active") status = confirmed.status;
        } catch {
            // API বন্ধ থাকলে webhook-এর খবরই রাখি; token তো মিলেছে
        }
    }
    await apply(
        order.id,
        {
            status: status ?? order.shipment.status ?? "sent",
            message: hook.message,
            deliveryFee: hook.deliveryFee,
            collectedAmount: hook.collectedAmount,
            payoutRef: hook.payoutRef,
        },
        "webhook",
    );
    return { ...reply, handshake: false, matched: true };
};

// ---------- Admin: হাতে বসানো ----------

const updateShipment = async (id: string, input: ShipmentUpdateInput, by: string) => {
    const order = await prisma.order.findUnique({ where: { id } });
    if (!order?.shipment) throw new ApiError(400, "This order was not sent to a courier");
    const s = order.shipment;
    const next: Shipment = { ...s };
    if (input.status) next.status = input.status;
    if (input.message !== undefined) next.message = input.message || null;
    if (input.trackingCode !== undefined) next.trackingCode = input.trackingCode || null;
    if (input.trackingUrl !== undefined) next.trackingUrl = input.trackingUrl || null;
    if (input.deliveryFee !== undefined) next.deliveryFee = input.deliveryFee;
    if (input.collectedAmount !== undefined) next.collectedAmount = input.collectedAmount;
    if (input.autoSync !== undefined) next.autoSync = input.autoSync;
    if (input.payoutStatus !== undefined) next.payoutStatus = input.payoutStatus as CourierPayoutStatus | null;
    if (input.payoutAmount !== undefined) next.payoutAmount = input.payoutAmount;
    if (input.payoutRef !== undefined) next.payoutRef = input.payoutRef || null;
    if (input.payoutAt !== undefined) next.payoutAt = input.payoutAt;
    if (next.payoutStatus === "PAID") {
        next.payoutAt = next.payoutAt ?? new Date();
        next.payoutAmount = next.payoutAmount ?? Math.max(0, (next.collectedAmount ?? s.codAmount) - (next.deliveryFee ?? 0));
    }
    if (input.orderStatus === "DELIVERED") next.deliveredAt = s.deliveredAt ?? new Date();
    if (input.orderStatus === "RETURNED") next.returnedAt = s.returnedAt ?? new Date();
    next.events = withEvent(s, next.status ?? "updated", input.note ?? "Updated by admin", "admin");

    await prisma.order.update({
        where: { id },
        data: { shipment: { set: next }, ...(input.trackingCode !== undefined && { trackingCode: next.trackingCode }) },
    });
    if (input.orderStatus && input.orderStatus !== order.status) {
        const note = input.note || (input.orderStatus === "DELIVERED" ? `Delivered (${s.courierName})` : `Returned by ${s.courierName}`);
        await orderService.systemSetStatus(id, input.orderStatus, note, by);
    }
    return orderService.getByIdForAdmin(id);
};

// ---------- Courier payment (settlement) ----------

const payouts = async (q: PayoutQuery) => {
    const base: Prisma.OrderWhereInput = { shipment: { isSet: true }, status: { in: ["DELIVERED", "RETURNED", "SHIPPED"] } };
    const where: Prisma.OrderWhereInput = {
        ...base,
        ...(q.provider && { shipment: { is: { provider: q.provider } } }),
    };
    const rows = await prisma.order.findMany({
        where,
        orderBy: { updatedAt: "desc" },
        select: { id: true, orderNumber: true, status: true, total: true, customer: true, shipment: true, deliveredAt: true },
    });
    const due = (o: (typeof rows)[number]) => Math.max(0, (o.shipment!.collectedAmount ?? (o.status === "DELIVERED" ? o.shipment!.codAmount : 0)) - (o.shipment!.deliveryFee ?? 0));
    const delivered = rows.filter((o) => o.status === "DELIVERED" || o.shipment!.deliveredAt);
    const pending = delivered.filter((o) => o.shipment!.payoutStatus !== "PAID" && o.shipment!.payoutStatus !== "NONE");
    const paid = rows.filter((o) => o.shipment!.payoutStatus === "PAID");
    const sum = <T>(l: T[], f: (x: T) => number) => l.reduce((a, x) => a + f(x), 0);
    const summary = {
        collected: sum(delivered, (o) => o.shipment!.collectedAmount ?? o.shipment!.codAmount),
        charges: sum(rows, (o) => o.shipment!.deliveryFee ?? 0),
        pendingAmount: sum(pending, due),
        pendingCount: pending.length,
        paidAmount: sum(paid, (o) => o.shipment!.payoutAmount ?? due(o)),
        paidCount: paid.length,
        returned: rows.filter((o) => o.status === "RETURNED").length,
        inTransit: rows.filter((o) => o.status === "SHIPPED").length,
    };
    const list = q.payout === "PAID" ? paid : q.payout === "PENDING" ? pending : rows;
    const items = list.slice((q.page - 1) * q.limit, q.page * q.limit).map((o) => ({
        id: o.id,
        orderNumber: o.orderNumber,
        status: o.status,
        total: o.total,
        customer: { name: o.customer.name, phone: o.customer.phone },
        due: due(o),
        shipment: o.shipment,
    }));
    return { summary, items, total: list.length, page: q.page, limit: q.limit };
};

const markPaid = async (ids: string[], ref: string | undefined, at: Date | undefined, by: string) => {
    const orders = await prisma.order.findMany({ where: { id: { in: ids }, shipment: { isSet: true } } });
    for (const o of orders) {
        const s = o.shipment!;
        if (s.payoutStatus === "PAID") continue;
        await prisma.order.update({
            where: { id: o.id },
            data: {
                shipment: {
                    set: {
                        ...s,
                        payoutStatus: "PAID",
                        payoutRef: ref || s.payoutRef || null,
                        payoutAt: at ?? new Date(),
                        payoutAmount: s.payoutAmount ?? Math.max(0, (s.collectedAmount ?? s.codAmount) - (s.deliveryFee ?? 0)),
                        events: withEvent(s, "payout_received", `Marked paid by ${by}${ref ? ` (${ref})` : ""}`, "admin"),
                    },
                },
            },
        });
    }
    return { updated: orders.length };
};

// Steadfast-এর payment তালিকা থেকে কোন order-এর টাকা এসেছে মিলিয়ে নেওয়া
const syncSteadfastPayouts = async () => {
    const r = await getCourierRow();
    if (!r.autoPayout || !enabledProviders(r).includes("STEADFAST")) return 0;
    let updated = 0;
    for (const p of await courierApi.steadfastPayouts()) {
        for (const item of p.items) {
            const o = await prisma.order.findFirst({
                where: { shipment: { is: { provider: "STEADFAST", consignmentId: item.consignmentId } } },
                select: { id: true, shipment: true },
            });
            if (!o?.shipment || o.shipment.payoutStatus === "PAID") continue;
            await apply(
                o.id,
                {
                    status: o.shipment.status ?? "delivered",
                    deliveryFee: item.deliveryFee,
                    payoutRef: p.ref,
                    payoutAmount: item.amount != null && item.deliveryFee != null ? item.amount - item.deliveryFee : null,
                    payoutAt: p.paidAt,
                },
                "poll",
            );
            updated++;
        }
    }
    return updated;
};

// ঘণ্টায় একবার: পথে থাকা parcel-এর অবস্থা, আর delivered কিন্তু টাকা না পাওয়া Pathao parcel
const refreshShipped = async () => {
    const monthAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const orders = await prisma.order.findMany({
        where: {
            OR: [
                { status: "SHIPPED", shipment: { is: { provider: { not: "OTHER" } } } },
                { status: "DELIVERED", deliveredAt: { gte: monthAgo }, shipment: { is: { provider: "PATHAO", payoutStatus: "PENDING" } } },
            ],
        },
        select: { id: true, orderNumber: true },
        orderBy: { updatedAt: "asc" },
        take: 150,
    });
    for (const o of orders) {
        try {
            await refresh(o.id);
        } catch (error) {
            console.error(`Courier status ${o.orderNumber}:`, error instanceof Error ? error.message : error);
        }
    }
    try {
        await syncSteadfastPayouts();
    } catch (error) {
        console.error("Steadfast payouts:", error instanceof Error ? error.message : error);
    }
};

let timer: NodeJS.Timeout | null = null;
const startStatusJob = () => {
    if (timer) return;
    timer = setInterval(() => void refreshShipped(), 60 * 60 * 1000);
    timer.unref();
};

export const courierService = { options, send, refresh, redxAreas, refreshShipped, startStatusJob, webhook, updateShipment, payouts, markPaid, syncSteadfastPayouts };
