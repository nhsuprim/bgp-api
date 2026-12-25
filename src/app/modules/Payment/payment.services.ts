import { Order, Prisma } from "@prisma/client";
import { prisma } from "../../shared/prisma";
import { ApiError } from "../../helpers/ApiError";
import { env } from "../../config/env";
import { orderService } from "../Order/order.services";
import { orderSms } from "../Order/order.sms";
import { orderEmail } from "../Order/order.email";
import { bkash } from "./bkash";
import { nagad } from "./nagad";
import { activeGateways, getGatewayRow } from "./payment.settings";
import { integrationService } from "../Integration/integration.services";
import { PaymentRefundInput, PaymentStartInput } from "./payment.validation";

const GATEWAY_METHODS = ["BKASH", "NAGAD"] as const;
const isGatewayOrder = (o: Pick<Order, "paymentMethod">) => (GATEWAY_METHODS as readonly string[]).includes(o.paymentMethod);

const apiUrl = () => env.uploads.publicUrl;
const successPage = (o: Pick<Order, "orderNumber" | "customer">, result: "success" | "failed" | "cancelled") =>
    `${env.frontendUrl}/order-success?${new URLSearchParams({ order: o.orderNumber, phone: o.customer.phone, payment: result })}`;

const deadline = (o: Pick<Order, "createdAt">, minutes: number) => new Date(o.createdAt.getTime() + minutes * 60 * 1000);

// Customer "Pay now" চাপলে: bKash/Nagad-এর payment page-এর link বানায়
const start = async ({ orderNumber, phone }: PaymentStartInput, ip: string, userAgent: string) => {
    const order = await prisma.order.findFirst({ where: { orderNumber, ...(phone && { customer: { is: { phone } } }) } });
    if (!order) throw new ApiError(404, "Order not found");
    if (!isGatewayOrder(order)) throw new ApiError(400, "This order is not for online payment");
    if (order.paymentStatus !== "UNPAID") throw new ApiError(400, "This order is already paid");
    if (order.status === "CANCELLED" || order.status === "RETURNED") throw new ApiError(400, "This order was cancelled");
    const gw = await activeGateways();
    if (deadline(order, gw.unpaidTimeoutMinutes) < new Date()) throw new ApiError(400, "Payment time is over for this order. Please place the order again");
    if (order.total <= 0) throw new ApiError(400, "Nothing to pay for this order");

    let created: { paymentId: string; url: string; reference?: string };
    if (order.paymentMethod === "BKASH") {
        if (!gw.bkash) throw new ApiError(400, "bKash payment is not available right now");
        created = await bkash.create({
            amount: order.total,
            invoice: order.orderNumber,
            payerReference: order.customer.phone,
            callbackURL: `${apiUrl()}/api/v1/payments/bkash/callback`,
        });
    } else {
        if (!gw.nagad) throw new ApiError(400, "Nagad payment is not available right now");
        // Nagad-এ একই orderId দুবার চলে না, তাই প্রতি চেষ্টায় আলাদা
        const reference = `${order.orderNumber}${Date.now().toString(36).toUpperCase()}`.slice(0, 20);
        const res = await nagad.create({
            amount: order.total,
            orderId: reference,
            callbackURL: `${apiUrl()}/api/v1/payments/nagad/callback`,
            ip,
            mobile: /mobile|android|iphone/i.test(userAgent),
            info: { orderNumber: order.orderNumber },
        });
        created = { ...res, reference };
    }

    await prisma.order.update({
        where: { id: order.id },
        data: {
            gateway: {
                set: {
                    provider: order.paymentMethod === "BKASH" ? "BKASH" : "NAGAD",
                    paymentId: created.paymentId,
                    reference: created.reference ?? null,
                    amount: order.total,
                    status: "INITIATED",
                    createdAt: new Date(),
                },
            },
        },
    });
    return { url: created.url };
};

type Outcome = { status: "COMPLETED"; trxId: string; payer: string | null; amount: number } | { status: "FAILED" | "CANCELLED" | "INITIATED"; message: string };

// gateway-কে জিজ্ঞেস করে আসল অবস্থা জানা (callback-এর query কখনো বিশ্বাস করা হয় না)
const checkBkash = async (order: Order, execute: boolean): Promise<Outcome> => {
    const gw = order.gateway!;
    const data = execute ? await bkash.execute(gw.paymentId) : await bkash.query(gw.paymentId);
    if (data.transactionStatus === "Completed" && data.trxID) {
        if (data.merchantInvoiceNumber && data.merchantInvoiceNumber !== order.orderNumber) return { status: "FAILED", message: "Invoice number did not match" };
        if (Math.abs(Number(data.amount) - gw.amount) > 0.009) return { status: "FAILED", message: `Paid amount ${data.amount} did not match` };
        return { status: "COMPLETED", trxId: data.trxID, payer: data.customerMsisdn ?? null, amount: Number(data.amount) };
    }
    if (data.transactionStatus === "Initiated") return { status: "INITIATED", message: "Payment not completed yet" };
    return { status: "FAILED", message: data.statusMessage || data.errorMessage || `bKash status: ${data.transactionStatus ?? "unknown"}` };
};

const checkNagad = async (order: Order): Promise<Outcome> => {
    const gw = order.gateway!;
    const data = await nagad.verify(gw.paymentId);
    if (data.status === "Success") {
        if (gw.reference && data.orderId !== gw.reference) return { status: "FAILED", message: "Order id did not match" };
        if (Math.abs(Number(data.amount) - gw.amount) > 0.009) return { status: "FAILED", message: `Paid amount ${data.amount} did not match` };
        return { status: "COMPLETED", trxId: data.issuerPaymentRefNo || data.paymentRefId || gw.paymentId, payer: data.clientMobileNo ?? null, amount: Number(data.amount) };
    }
    if (data.status === "Cancelled" || data.status === "Aborted") return { status: "CANCELLED", message: data.message || "Payment cancelled" };
    if (data.status === "Ready" || data.status === "Initiated" || data.status === "OrderInitiated") return { status: "INITIATED", message: "Payment not completed yet" };
    return { status: "FAILED", message: data.message || `Nagad status: ${data.status ?? "unknown"}` };
};

// ফলাফল order-এ লেখা। একই payment দুবার লেখা হয় না (paymentStatus UNPAID শর্ত)
const record = async (order: Order, outcome: Outcome, by: string) => {
    const gw = order.gateway!;
    if (outcome.status === "COMPLETED") {
        const late = order.status === "CANCELLED";
        const res = await prisma.order.updateMany({
            where: { id: order.id, paymentStatus: "UNPAID", gateway: { is: { paymentId: gw.paymentId } } },
            data: {
                paymentStatus: "PAID",
                paidAt: new Date(),
                transactionId: outcome.trxId,
                gateway: { set: { ...gw, status: "COMPLETED", trxId: outcome.trxId, payer: outcome.payer, message: null, completedAt: new Date() } },
                history: {
                    push: {
                        status: order.status,
                        note: `Paid ৳${outcome.amount} by ${gw.provider === "BKASH" ? "bKash" : "Nagad"} (TrxID ${outcome.trxId})${late ? ". Order was already cancelled, please refund" : ""}`,
                        by,
                        at: new Date(),
                    },
                },
            },
        });
        if (res.count > 0) {
            // Meta CAPI: await করি যাতে response-এর আগেই যায় (ব্যর্থ হলেও পেমেন্ট আটকায় না)
            await Promise.allSettled([integrationService.sendMetaPurchase(order)]);
            if (!late) {
                void orderSms.notify(order.id, "PLACED");
                void orderEmail.notify(order.id, "PLACED");
            }
        }
        return res.count > 0 || order.paymentStatus === "PAID";
    }
    if (outcome.status !== "INITIATED" && gw.status === "INITIATED") {
        await prisma.order.updateMany({
            where: { id: order.id, paymentStatus: "UNPAID", gateway: { is: { paymentId: gw.paymentId, status: "INITIATED" } } },
            data: { gateway: { set: { ...gw, status: outcome.status, message: outcome.message.slice(0, 200) } } },
        });
    }
    return false;
};

const findByGatewayId = (paymentId: string) => prisma.order.findFirst({ where: { gateway: { is: { paymentId } } } });

// bKash payment page থেকে ফেরা: ?paymentID=...&status=success|failure|cancel
const bkashCallback = async (query: Record<string, unknown>) => {
    const paymentID = typeof query.paymentID === "string" ? query.paymentID.slice(0, 100) : "";
    const order = paymentID ? await findByGatewayId(paymentID) : null;
    if (!order) return `${env.frontendUrl}/track-order?payment=failed`;
    if (order.paymentStatus === "PAID") return successPage(order, "success");
    if (query.status !== "success") {
        await record(order, { status: query.status === "cancel" ? "CANCELLED" : "FAILED", message: query.status === "cancel" ? "Customer cancelled" : "Payment failed" }, "bKash");
        return successPage(order, query.status === "cancel" ? "cancelled" : "failed");
    }
    try {
        const outcome = await checkBkash(order, true);
        const paid = await record(order, outcome, "bKash");
        return successPage(order, paid ? "success" : "failed");
    } catch (error) {
        console.error("bKash callback error:", error instanceof Error ? error.message : error);
        return successPage(order, "failed");
    }
};

// Nagad থেকে ফেরা: ?order_id=...&payment_ref_id=...&status=Success|Aborted...
const nagadCallback = async (query: Record<string, unknown>) => {
    const ref = typeof query.payment_ref_id === "string" ? query.payment_ref_id.slice(0, 120) : "";
    const order = ref ? await findByGatewayId(ref) : null;
    if (!order) return `${env.frontendUrl}/track-order?payment=failed`;
    if (order.paymentStatus === "PAID") return successPage(order, "success");
    try {
        const outcome = await checkNagad(order);
        const paid = await record(order, outcome, "Nagad");
        return successPage(order, paid ? "success" : outcome.status === "CANCELLED" ? "cancelled" : "failed");
    } catch (error) {
        console.error("Nagad callback error:", error instanceof Error ? error.message : error);
        return successPage(order, "failed");
    }
};

// Admin "Check payment": gateway থেকে আবার মিলিয়ে দেখা
const recheck = async (id: string) => {
    const order = await prisma.order.findUnique({ where: { id } });
    if (!order) throw new ApiError(404, "Order not found");
    if (!order.gateway) throw new ApiError(400, "The customer has not started an online payment for this order");
    if (order.paymentStatus !== "UNPAID") return { paid: order.paymentStatus === "PAID", message: `Payment is ${order.paymentStatus.toLowerCase()}` };
    const outcome = order.gateway.provider === "BKASH" ? await checkBkash(order, false) : await checkNagad(order);
    const paid = await record(order, outcome, "Payment check");
    return { paid, message: paid ? "Payment received" : outcome.status === "COMPLETED" ? "Payment received" : outcome.message };
};

const refund = async (id: string, input: PaymentRefundInput, by: string) => {
    const order = await prisma.order.findUnique({ where: { id } });
    if (!order) throw new ApiError(404, "Order not found");
    const gw = order.gateway;
    if (order.paymentStatus !== "PAID" || !gw || gw.status !== "COMPLETED" || !gw.trxId) throw new ApiError(400, "Only a paid bKash payment can be refunded from here");
    if (gw.provider !== "BKASH") throw new ApiError(400, "Nagad refund is done from the Nagad merchant panel. After that, mark the payment as Refunded here");
    const amount = input.amount ?? gw.amount;
    if (amount > gw.amount) throw new ApiError(400, `Refund cannot be more than ৳${gw.amount}`);
    const { refundTrxId } = await bkash.refund({ paymentID: gw.paymentId, trxID: gw.trxId, amount, reason: input.reason, sku: order.orderNumber });
    return prisma.order.update({
        where: { id },
        data: {
            paymentStatus: "REFUNDED",
            gateway: { set: { ...gw, refundTrxId, refundedAt: new Date() } },
            history: { push: { status: order.status, note: `Refunded ৳${amount} by bKash (TrxID ${refundTrxId}). ${input.reason}`, by, at: new Date() } },
        },
    });
};

// সময়ের মধ্যে pay না হলে: শেষবার gateway-তে দেখে নিয়ে order cancel, stock ও coupon ফেরত
const expireUnpaid = async () => {
    const setting = await getGatewayRow();
    const cutoff = new Date(Date.now() - setting.unpaidTimeoutMinutes * 60 * 1000);
    const where: Prisma.OrderWhereInput = { paymentMethod: { in: [...GATEWAY_METHODS] }, paymentStatus: "UNPAID", status: "PENDING", createdAt: { lt: cutoff } };
    const orders = await prisma.order.findMany({ where, take: 50 });
    for (const order of orders) {
        try {
            if (order.gateway?.status === "INITIATED") {
                const outcome = order.gateway.provider === "BKASH" ? await checkBkash(order, false) : await checkNagad(order);
                if (await record(order, outcome, "Payment check")) continue;
            }
            await orderService.systemCancel(order.id, "Online payment was not completed in time");
        } catch (error) {
            console.error(`Unpaid order ${order.orderNumber}:`, error instanceof Error ? error.message : error);
        }
    }
};

let timer: NodeJS.Timeout | null = null;
const startExpiryJob = () => {
    if (timer) return;
    timer = setInterval(() => void expireUnpaid(), 5 * 60 * 1000);
    timer.unref();
};

export const paymentService = { start, bkashCallback, nagadCallback, recheck, refund, expireUnpaid, startExpiryJob, deadline };
