import { OrderStatus, PaymentStatus, Prisma } from "@prisma/client";
import { prisma } from "../../shared/prisma";
import { orderSms } from "./order.sms";
import { orderEmail } from "./order.email";
import { ApiError } from "../../helpers/ApiError";
import { fileUploader } from "../../helpers/fileUploaders";
import { revalidateFrontend } from "../../utils/revalidateFrontend";
import { customizationCategoryIds, needsCustomization } from "../Product/product.services";
import { couponService } from "../Coupon/coupon.services";
import { activeGateways } from "../Payment/payment.settings";
import { integrationService } from "../Integration/integration.services";
import { OrderAdminCreateInput, OrderAdminListQuery, OrderCreateInput, OrderSettingsInput, OrderStatusValue, OrderUpdateInput } from "./order.validation";

type Tx = Prisma.TransactionClient;
const KEY = "main";
// Customer নিজে টাকা পাঠিয়ে Transaction ID দেয় (gateway ছাড়া)
const isPersonal = (method: string) => method === "BKASH_PERSONAL" || method === "NAGAD_PERSONAL";

// ---------- Settings (ডেলিভারি চার্জ, পেমেন্ট) ----------

const getSettings = async () => (await prisma.orderSetting.findUnique({ where: { key: KEY } })) ?? prisma.orderSetting.create({ data: { key: KEY } });

type Setting = Awaited<ReturnType<typeof getSettings>>;

const isInside = (setting: Setting, district: string) => setting.insideDistricts.some((d) => d.toLowerCase() === district.trim().toLowerCase());

// ঢাকার ভিতরে/বাইরে + ফ্রি ডেলিভারির সীমা। চার্জ ঠিক করা না থাকলে set = false (পরে admin বসাবে)
const quoteDelivery = (setting: Setting, district: string, subtotal: number) => {
    if (setting.freeDeliveryMin !== null && subtotal >= setting.freeDeliveryMin) return { fee: 0, set: true };
    const charge = isInside(setting, district) ? setting.insideDhakaCharge : setting.outsideDhakaCharge;
    return charge === null ? { fee: 0, set: false } : { fee: charge, set: true };
};

const getCheckoutSettings = async () => {
    const [s, gw] = await Promise.all([getSettings(), activeGateways()]);
    return {
        bkashEnabled: gw.bkash,
        nagadEnabled: gw.nagad,
        unpaidTimeoutMinutes: gw.unpaidTimeoutMinutes,
        insideDhakaCharge: s.insideDhakaCharge,
        outsideDhakaCharge: s.outsideDhakaCharge,
        freeDeliveryMin: s.freeDeliveryMin,
        insideDistricts: s.insideDistricts,
        codEnabled: s.codEnabled,
        onlineEnabled: s.onlineEnabled,
        onlineLabel: s.onlineLabel,
        onlineInstructions: s.onlineInstructions,
        codInsideOnly: s.codInsideOnly,
        bkashPersonalEnabled: s.bkashPersonalEnabled && Boolean(s.bkashPersonalNumber),
        bkashPersonalNumber: s.bkashPersonalEnabled ? s.bkashPersonalNumber : "",
        bkashPersonalCharge: s.bkashPersonalCharge,
        nagadPersonalEnabled: s.nagadPersonalEnabled && Boolean(s.nagadPersonalNumber),
        nagadPersonalNumber: s.nagadPersonalEnabled ? s.nagadPersonalNumber : "",
        nagadPersonalCharge: s.nagadPersonalCharge,
        pickupEnabled: s.pickupEnabled,
        pickupLabel: s.pickupLabel,
        pickupAddress: s.pickupAddress,
        giftWrapEnabled: s.giftWrapEnabled,
        giftWrapLabel: s.giftWrapLabel,
        giftWrapPrice: s.giftWrapPrice,
    };
};

const updateSettings = async (payload: OrderSettingsInput) => {
    await getSettings();
    const gw = await activeGateways();
    if (!payload.codEnabled && !payload.onlineEnabled && !payload.bkashPersonalEnabled && !payload.nagadPersonalEnabled && !gw.bkash && !gw.nagad) throw new ApiError(400, "Keep at least one payment method on");
    const setting = await prisma.orderSetting.update({ where: { key: KEY }, data: payload });
    await revalidateFrontend(["order-settings"]);
    return setting;
};

// Server চালু হলে একবার: পুরনো setting-এ Nagad Cash Out-এর field না থাকলে default বসাই (না থাকলে Prisma পড়তে পারে না)
export const ensureOrderSettingDefaults = async () => {
    const defaults = { nagadPersonalEnabled: false, nagadPersonalNumber: "", nagadPersonalCharge: 0 };
    await prisma
        .$runCommandRaw({
            update: "order_settings",
            updates: Object.entries(defaults).map(([k, v]) => ({ q: { [k]: { $exists: false } }, u: { $set: { [k]: v } }, multi: true })),
        })
        .catch((error) => console.error("[Order] could not set payment defaults:", error instanceof Error ? error.message : error));
};

// ---------- Checkout ----------

const productSelect = {
    id: true,
    name: true,
    slug: true,
    sku: true,
    status: true,
    images: true,
    options: true,
    variants: true,
    basePrice: true,
    discountPrice: true,
    buyingPrice: true,
    stock: true,
    trackStock: true,
    minOrderQty: true,
    maxOrderQty: true,
    customizationMode: true,
    categoryId: true,
    updatedAt: true,
    category: { select: { isActive: true, parentId: true, parent: { select: { isActive: true } } } },
} as const;
type ProductRow = Prisma.ProductGetPayload<{ select: typeof productSelect }>;

const variantText = (options: { name: string; value: string }[]) => options.map((o) => `${o.name}: ${o.value}`).join(" / ");

// Order / invoice number: BGP + YYMM + মাসের ক্রমিক (৩ ঘর), যেমন জানুয়ারি 2027-এর প্রথম order → BGP2701001
// প্রতি মাসে আলাদা counter (key "order-2701"), তাই নতুন মাসে আবার 001 থেকে; 999-এর পরে 1000, 1001 ...
const nextOrderNumber = async (tx: Tx) => {
    const parts = new Intl.DateTimeFormat("en-GB", { year: "2-digit", month: "2-digit", timeZone: "Asia/Dhaka" }).formatToParts(new Date());
    const yymm = `${parts.find((p) => p.type === "year")!.value}${parts.find((p) => p.type === "month")!.value}`;
    const key = `order-${yymm}`;
    const counter = await tx.counter.upsert({ where: { key }, create: { key, value: 1 }, update: { value: { increment: 1 } } });
    return `BGP${yymm}${String(counter.value).padStart(3, "0")}`;
};

// Customization: admin-এর নিয়ম অনুযায়ী যাচাই; যে product-এ লাগে না সেখানে বাদ
const checkCustomization = (
    product: ProductRow,
    input: OrderCreateInput["items"][number]["customization"],
    rules: { ids: Set<string> | null; setting: Prisma.ProductPageSettingGetPayload<{ select: { customization: true } }>["customization"] },
) => {
    const c = rules.setting;
    if (!c || !needsCustomization({ categoryId: product.categoryId, customizationMode: product.customizationMode, category: { parentId: product.category.parentId } }, rules.ids))
        return null;
    const images = c.imageEnabled ? (input?.images ?? []) : [];
    const text = c.textEnabled ? (input?.text ?? "").trim() : "";
    const design = c.designEnabled ? (input?.design ?? null) : null;
    if (images.length > c.imageMax) throw new ApiError(400, `${product.name}: up to ${c.imageMax} images`);
    if (c.imageEnabled && c.imageRequired && !images.length) throw new ApiError(400, `${product.name}: please upload your image`);
    if (c.textEnabled && c.textRequired && !text) throw new ApiError(400, `${product.name}: please write ${c.textLabel}`);
    if (design && !c.designOptions.includes(design)) throw new ApiError(400, `${product.name}: invalid ${c.designLabel}`);
    if (c.designEnabled && c.designRequired && c.designOptions.length && !design) throw new ApiError(400, `${product.name}: please choose ${c.designLabel}`);
    return { images, text: text || null, design };
};

type ClientInfo = { userAgent?: string | null; fbp?: string | null; fbc?: string | null };

type LineInput = OrderCreateInput["items"][number] & { price?: number | null; note?: string | null };
type CustomizationRules = Parameters<typeof checkCustomization>[2];

// Cart-এর লাইন যাচাই, দাম বসানো আর stock কমানো (checkout আর admin-এর order দুটোতেই)
// rules = null মানে admin বানাচ্ছে: draft product চলে, min/max qty আর customization-এর নিয়ম লাগে না, দাম বদলানো যায়
const reserveLines = async (tx: Tx, items: LineInput[], rules: CustomizationRules | null) => {
    const admin = rules === null;
    const products = new Map<string, ProductRow>();
    const rows = await tx.product.findMany({ where: { id: { in: [...new Set(items.map((i) => i.productId))] } }, select: productSelect });
    rows.forEach((p) => products.set(p.id, p));

    // একই product/variant কয়টা নেওয়া হচ্ছে (stock যাচাইয়ের জন্য মোট)
    const wanted = new Map<string, number>();
    const lines = items.map((item) => {
        const p = products.get(item.productId);
        const visible = admin
            ? p && p.status !== "ARCHIVED"
            : p && p.status === "ACTIVE" && p.category.isActive && (!p.category.parentId || p.category.parent?.isActive);
        if (!p || !visible) throw new ApiError(400, admin ? "A product is no longer available" : "A product in your cart is no longer available. Please remove it and try again");

        let price: number;
        let buyingPrice = p.buyingPrice ?? null;
        let image = p.images[0]?.url ?? null;
        let variantLabel: string | null = null;
        let sku = p.sku ?? null;
        if (p.options.length) {
            const v = p.variants.find((x) => x.id === item.variantId && x.isActive);
            if (!v) throw new ApiError(400, `${p.name}: please choose an option again`);
            price = v.discountPrice ?? v.basePrice;
            buyingPrice = v.buyingPrice ?? buyingPrice;
            image = p.images.find((img) => img.publicId === v.imageId)?.url ?? image;
            variantLabel = variantText(v.options);
            sku = v.sku ?? sku;
        } else {
            price = p.discountPrice ?? p.basePrice;
        }
        if (admin && item.price !== undefined && item.price !== null) price = item.price;

        const key = p.options.length ? `${p.id}:${item.variantId}` : p.id;
        const total = (wanted.get(key) ?? 0) + item.quantity;
        wanted.set(key, total);
        if (!admin && total < p.minOrderQty) throw new ApiError(400, `${p.name}: minimum ${p.minOrderQty} pcs`);
        if (!admin && p.maxOrderQty && total > p.maxOrderQty) throw new ApiError(400, `${p.name}: maximum ${p.maxOrderQty} pcs per order`);

        const note = item.note?.trim();
        return {
            productId: p.id,
            variantId: p.options.length ? (item.variantId ?? null) : null,
            categoryId: p.categoryId,
            name: p.name,
            slug: p.slug,
            sku,
            image,
            variantLabel,
            price,
            buyingPrice,
            quantity: item.quantity,
            customization: admin ? (note ? { images: [], text: note, design: null } : null) : checkCustomization(p, item.customization, rules),
        };
    });

    // Stock কমানো: অন্য কেউ একই সময়ে কিনলে (updatedAt বদলালে) আটকায়
    for (const p of products.values()) {
        const qty = lines.filter((l) => l.productId === p.id).reduce((s, l) => s + l.quantity, 0);
        if (p.options.length) {
            const variants = p.variants.map((v) => {
                const take = lines.filter((l) => l.productId === p.id && l.variantId === v.id).reduce((s, l) => s + l.quantity, 0);
                if (take && p.trackStock && v.stock < take) throw new ApiError(409, `${p.name} (${variantText(v.options)}): only ${v.stock} left in stock`);
                return { ...v, stock: p.trackStock ? v.stock - take : v.stock };
            });
            const stock = variants.filter((v) => v.isActive).reduce((s, v) => s + v.stock, 0);
            const res = await tx.product.updateMany({
                where: { id: p.id, updatedAt: p.updatedAt },
                data: { variants: { set: variants }, stock, soldCount: { increment: qty } },
            });
            if (!res.count) throw new ApiError(409, "Stock just changed. Please try again");
        } else {
            if (p.trackStock && p.stock < qty) throw new ApiError(409, `${p.name}: only ${Math.max(p.stock, 0)} left in stock`);
            const res = await tx.product.updateMany({
                where: { id: p.id, ...(p.trackStock && { stock: { gte: qty } }) },
                data: { ...(p.trackStock && { stock: { decrement: qty } }), soldCount: { increment: qty } },
            });
            if (!res.count) throw new ApiError(409, `${p.name}: not enough stock`);
        }
    }
    return { rows, lines };
};

const create = async (payload: OrderCreateInput, userId: string | null, ip: string | null, client: ClientInfo = {}) => {
    const [setting, ids, pageSetting] = await Promise.all([
        getSettings(),
        customizationCategoryIds(),
        prisma.productPageSetting.findUnique({ where: { key: "main" }, select: { customization: true } }),
    ]);
    if (payload.paymentMethod === "COD" && !setting.codEnabled) throw new ApiError(400, "Cash on delivery is not available");
    const pickup = payload.delivery === "PICKUP";
    if (pickup && !setting.pickupEnabled) throw new ApiError(400, "Pickup is not available. Please choose home delivery");
    if (payload.giftWrap && !setting.giftWrapEnabled) throw new ApiError(400, "Gift wrapping is not available");
    const deliveryMethod = pickup ? "PICKUP" : isInside(setting, payload.customer.district) ? "INSIDE" : "OUTSIDE";
    if (payload.paymentMethod === "COD" && setting.codInsideOnly && deliveryMethod === "OUTSIDE")
        throw new ApiError(400, "Cash on delivery is only for inside Dhaka. Please pay online");
    // Pickup: courier যায় না, ঠিকানার জায়গায় দোকানের ঠিকানা
    const customer = pickup
        ? { ...payload.customer, address: [setting.pickupLabel, setting.pickupAddress].filter(Boolean).join(": "), district: payload.customer.district || "Pickup" }
        : payload.customer;
    // Coupon/OTP: যিনি কিনছেন তার নম্বর
    const buyerPhone = payload.billing?.phone ?? payload.customer.phone;
    if (payload.paymentMethod === "ONLINE" && !setting.onlineEnabled) throw new ApiError(400, "Online payment is not available");
    if (payload.paymentMethod === "BKASH_PERSONAL" && !(setting.bkashPersonalEnabled && setting.bkashPersonalNumber))
        throw new ApiError(400, "bKash Cash Out is not available right now");
    if (payload.paymentMethod === "NAGAD_PERSONAL" && !(setting.nagadPersonalEnabled && setting.nagadPersonalNumber))
        throw new ApiError(400, "Nagad Cash Out is not available right now");
    if (payload.paymentMethod === "BKASH" || payload.paymentMethod === "NAGAD") {
        const gw = await activeGateways();
        if (!(payload.paymentMethod === "BKASH" ? gw.bkash : gw.nagad))
            throw new ApiError(400, `${payload.paymentMethod === "BKASH" ? "bKash" : "Nagad"} payment is not available right now`);
    }
    const coupon = payload.couponCode ? await couponService.findByCode(payload.couponCode) : null;

    const order = await prisma.$transaction(
        async (tx) => {
            const { rows, lines } = await reserveLines(tx, payload.items, { ids, setting: pageSetting?.customization ?? null });

            const subtotal = lines.reduce((s, l) => s + l.price * l.quantity, 0);
            const costTotal = lines.reduce((s, l) => s + (l.buyingPrice ?? 0) * l.quantity, 0);
            const delivery = pickup ? { fee: 0, set: true } : quoteDelivery(setting, payload.customer.district, subtotal);
            const giftWrapFee = payload.giftWrap ? setting.giftWrapPrice : 0;

            // Coupon: server-এ আবার পুরো যাচাই, তারপর ব্যবহার সংখ্যা বাড়ানো
            let couponDiscount = 0;
            if (coupon) {
                const parents = new Map(rows.map((p) => [p.id, p.category.parentId]));
                const result = await couponService.evaluate(
                    coupon,
                    lines.map((l) => ({
                        productId: l.productId,
                        categoryId: l.categoryId,
                        parentCategoryId: parents.get(l.productId) ?? null,
                        price: l.price,
                        quantity: l.quantity,
                    })),
                    buyerPhone,
                    tx,
                );
                couponDiscount = result.discount;
                await couponService.reserve(tx, coupon);
            }

            // bKash/Nagad Cash Out: খরচ মোট দামের ওপর % হিসেবে
            const net = subtotal + delivery.fee + giftWrapFee - couponDiscount;
            const feePercent = payload.paymentMethod === "BKASH_PERSONAL" ? setting.bkashPersonalCharge : payload.paymentMethod === "NAGAD_PERSONAL" ? setting.nagadPersonalCharge : 0;
            const paymentFee = Math.round((net * feePercent) / 100);

            return tx.order.create({
                data: {
                    orderNumber: await nextOrderNumber(tx),
                    userId,
                    customer,
                    billing: payload.billing ?? null,
                    deliveryMethod,
                    giftWrap: payload.giftWrap,
                    giftWrapFee,
                    items: lines,
                    subtotal,
                    deliveryFee: delivery.fee,
                    deliveryFeeSet: delivery.set,
                    discount: couponDiscount,
                    couponCode: coupon?.code ?? null,
                    couponDiscount,
                    paymentFee,
                    total: net + paymentFee,
                    costTotal,
                    paymentMethod: payload.paymentMethod,
                    transactionId: payload.paymentMethod === "ONLINE" || isPersonal(payload.paymentMethod) ? (payload.transactionId ?? null) : null,
                    payerNumber: isPersonal(payload.paymentMethod) ? (payload.payerNumber ?? null) : null,
                    customerNote: payload.note ?? null,
                    history: [{ status: "PENDING", by: "Customer", at: new Date(), note: null }],
                    ip,
                    userAgent: client.userAgent ?? null,
                    fbp: client.fbp ?? null,
                    fbc: client.fbc ?? null,
                },
            });
        },
        { timeout: 15000 },
    );

    await revalidateFrontend(["products"]);
    // Meta Conversions API: COD/manual-এ এখনই, bKash/Nagad-এ টাকা আসার পরে।
    // await করি: Passenger/serverless-এ response যাওয়ার পর কাজ থেমে যেতে পারে। ব্যর্থ হলেও order আটকায় না (ভিতরে try/catch, ৫ সেকেন্ড timeout)।
    if (order.paymentMethod === "COD" || order.paymentMethod === "ONLINE" || isPersonal(order.paymentMethod))
        await Promise.allSettled([integrationService.sendMetaPurchase(order)]);
    // Confirm SMS (track link সহ): bKash/Nagad gateway-এ টাকা আসার পরে
    if (!GATEWAY.includes(order.paymentMethod)) {
        void orderSms.notify(order.id, "PLACED");
        void orderEmail.notify(order.id, "PLACED");
    }
    return toPublic(order, (await activeGateways()).unpaidTimeoutMinutes);
};

// ---------- Customer / Track ----------

type OrderRow = Prisma.OrderGetPayload<object>;

const GATEWAY = ["BKASH", "NAGAD"];

// Customer যা দেখে: কেনা দাম, admin note, IP বাদ
const toPublic = (o: OrderRow, timeoutMinutes: number) => ({
    id: o.id,
    orderNumber: o.orderNumber,
    status: o.status,
    customer: o.customer,
    billing: o.billing,
    deliveryMethod: o.deliveryMethod,
    giftWrap: o.giftWrap,
    giftWrapFee: o.giftWrapFee,
    paymentFee: o.paymentFee,
    advancePaid: o.advancePaid,
    payerNumber: o.payerNumber,
    transactionId: o.transactionId,
    items: o.items.map(({ buyingPrice: _b, categoryId: _c, ...l }) => l),
    subtotal: o.subtotal,
    deliveryFee: o.deliveryFee,
    deliveryFeeSet: o.deliveryFeeSet,
    discount: o.discount,
    couponCode: o.couponCode,
    couponDiscount: o.couponDiscount,
    total: o.total,
    paymentMethod: o.paymentMethod,
    paymentStatus: o.paymentStatus,
    paidAt: o.paidAt,
    gateway: o.gateway ? { provider: o.gateway.provider, status: o.gateway.status, trxId: o.gateway.trxId } : null,
    // bKash/Nagad: এই সময়ের মধ্যে pay না করলে order cancel হয়
    paymentDeadline:
        GATEWAY.includes(o.paymentMethod) && o.paymentStatus === "UNPAID" && o.status === "PENDING" ? new Date(o.createdAt.getTime() + timeoutMinutes * 60 * 1000) : null,
    shipment: o.shipment ? { courierName: o.shipment.courierName, trackingCode: o.shipment.trackingCode, trackingUrl: o.shipment.trackingUrl } : null,
    customerNote: o.customerNote,
    courier: o.courier,
    trackingCode: o.trackingCode,
    history: o.history.map(({ by: _by, ...h }) => h),
    createdAt: o.createdAt,
});

// নাম আর মোবাইলের মাঝের অংশ লুকানো: "Rahim Uddin" -> "R*** U***", "01712345678" -> "017*****678"
const maskName = (name: string) =>
    name
        .split(/\s+/)
        .filter(Boolean)
        .map((w) => `${w[0]}${"*".repeat(Math.min(Math.max(w.length - 1, 2), 4))}`)
        .join(" ");
const maskPhone = (phone: string) => (phone.length > 6 ? `${phone.slice(0, 3)}${"*".repeat(phone.length - 6)}${phone.slice(-3)}` : "***");

// Order number দিয়েই খোঁজা যায়। Order number ক্রমিক বলে অন্যের order খুঁজে পাওয়া সহজ,
// তাই মোবাইল না মিললে নাম/মোবাইল লুকানো থাকে আর ঠিকানা/নির্দেশনা আসে না।
const track = async (orderNumber: string, phone?: string) => {
    const order = await prisma.order.findFirst({ where: { orderNumber } });
    if (!order) throw new ApiError(404, "No order found with this order number");
    const full = toPublic(order, (await activeGateways()).unpaidTimeoutMinutes);
    if (phone && order.customer.phone === phone) return { ...full, masked: false };
    return {
        ...full,
        masked: true,
        customer: { ...full.customer, name: maskName(order.customer.name), phone: maskPhone(order.customer.phone), email: null, address: "" },
        billing: null,
        payerNumber: order.payerNumber ? maskPhone(order.payerNumber) : null,
        transactionId: null,
        customerNote: null,
    };
};

const getMine = async (userId: string, orderNumber: string) => {
    const order = await prisma.order.findFirst({ where: { orderNumber, userId } });
    if (!order) throw new ApiError(404, "Order not found");
    return toPublic(order, (await activeGateways()).unpaidTimeoutMinutes);
};

// ---------- Admin ----------

const dhakaDay = (date: string, end = false) => new Date(`${date}T${end ? "23:59:59.999" : "00:00:00.000"}+06:00`);

const getAllForAdmin = async (query: OrderAdminListQuery) => {
    const where: Prisma.OrderWhereInput = {};
    if (query.status) where.status = query.status;
    if (query.paymentStatus) where.paymentStatus = query.paymentStatus;
    if (query.paymentMethod) where.paymentMethod = query.paymentMethod;
    if (query.from || query.to) where.createdAt = { ...(query.from && { gte: dhakaDay(query.from) }), ...(query.to && { lte: dhakaDay(query.to, true) }) };
    if (query.q) {
        const digits = query.q.replace(/\D/g, "");
        where.OR = [
            { orderNumber: { contains: query.q.toUpperCase() } },
            { customer: { is: { name: { contains: query.q, mode: "insensitive" } } } },
            ...(digits.length >= 4 ? [{ customer: { is: { phone: { contains: digits } } } }] : []),
        ];
    }
    // tab-এর গণনা: status বাদে বাকি filter দিয়ে
    const { status: _s, ...countWhere } = where;
    const [rows, total, counts] = await Promise.all([
        prisma.order.findMany({
            where,
            orderBy: { createdAt: "desc" },
            skip: (query.page - 1) * query.limit,
            take: query.limit,
            select: {
                id: true,
                orderNumber: true,
                status: true,
                customer: true,
                items: true,
                total: true,
                costTotal: true,
                deliveryFee: true,
                discount: true,
                couponCode: true,
                paymentMethod: true,
                paymentStatus: true,
                shipment: { select: { courierName: true, trackingCode: true } },
                createdAt: true,
            },
        }),
        prisma.order.count({ where }),
        prisma.order.groupBy({ by: ["status"], where: countWhere, _count: { _all: true } }),
    ]);
    const items = rows.map(({ items: lines, costTotal, deliveryFee, discount, ...o }) => ({
        ...o,
        deliveryFee,
        itemCount: lines.reduce((s, l) => s + l.quantity, 0),
        firstItem: lines[0] ? { name: lines[0].name, image: lines[0].image } : null,
        profit: o.total - deliveryFee - costTotal,
    }));
    const statusCounts = Object.fromEntries(counts.map((c) => [c.status, c._count._all]));
    return { items, meta: { page: query.page, limit: query.limit, total, totalPages: Math.ceil(total / query.limit) }, statusCounts };
};

const getByIdForAdmin = async (id: string) => {
    const order = await prisma.order.findUnique({ where: { id }, include: { user: { select: { id: true, name: true, email: true, phone: true } } } });
    if (!order) throw new ApiError(404, "Order not found");
    const previousOrders = await prisma.order.count({ where: { id: { not: id }, customer: { is: { phone: order.customer.phone } } } });
    // Profit = বিক্রির দাম − কেনা দাম − ছাড় (ডেলিভারি চার্জ বাদে)
    const missingCost = order.items.filter((l) => l.buyingPrice === null).length;
    return { ...order, profit: order.subtotal - order.discount - order.costTotal, missingCost, previousOrders };
};

// কোন status থেকে কোথায় যাওয়া যায়
const NEXT: Record<OrderStatus, OrderStatus[]> = {
    PENDING: ["CONFIRMED", "CANCELLED"],
    CONFIRMED: ["PROCESSING", "SHIPPED", "CANCELLED"],
    PROCESSING: ["SHIPPED", "CANCELLED"],
    SHIPPED: ["DELIVERED", "RETURNED", "CANCELLED"],
    DELIVERED: ["RETURNED"],
    CANCELLED: [],
    RETURNED: [],
};

// Cancel/Return হলে stock ফেরত আর soldCount কমে
const restock = async (tx: Tx, order: OrderRow) => {
    for (const productId of new Set(order.items.map((l) => l.productId))) {
        const lines = order.items.filter((l) => l.productId === productId);
        const qty = lines.reduce((s, l) => s + l.quantity, 0);
        const p = await tx.product.findUnique({ where: { id: productId }, select: { variants: true, options: true, trackStock: true, soldCount: true } });
        if (!p) continue; // product মুছে ফেলা হয়েছে
        const soldCount = Math.max(0, p.soldCount - qty);
        if (p.options.length) {
            const variants = p.variants.map((v) => ({
                ...v,
                stock: p.trackStock ? v.stock + lines.filter((l) => l.variantId === v.id).reduce((s, l) => s + l.quantity, 0) : v.stock,
            }));
            const stock = variants.filter((v) => v.isActive).reduce((s, v) => s + v.stock, 0);
            await tx.product.update({ where: { id: productId }, data: { variants: { set: variants }, stock, soldCount } });
        } else {
            await tx.product.update({ where: { id: productId }, data: { ...(p.trackStock && { stock: { increment: qty } }), soldCount } });
        }
    }
};

// বাতিল/ফেরত order আবার চালু করলে: stock আবার কমে আর soldCount বাড়ে (stock না থাকলে আটকায়)
const takeStock = async (tx: Tx, order: OrderRow) => {
    for (const productId of new Set(order.items.map((l) => l.productId))) {
        const lines = order.items.filter((l) => l.productId === productId);
        const qty = lines.reduce((s, l) => s + l.quantity, 0);
        const p = await tx.product.findUnique({ where: { id: productId }, select: { name: true, variants: true, options: true, trackStock: true, stock: true } });
        if (!p) continue;
        if (p.options.length) {
            const variants = p.variants.map((v) => {
                const take = lines.filter((l) => l.variantId === v.id).reduce((s, l) => s + l.quantity, 0);
                if (take && p.trackStock && v.stock < take) throw new ApiError(409, `${p.name}: only ${v.stock} left in stock, cannot reopen this order`);
                return { ...v, stock: p.trackStock ? v.stock - take : v.stock };
            });
            const stock = variants.filter((v) => v.isActive).reduce((s, v) => s + v.stock, 0);
            await tx.product.update({ where: { id: productId }, data: { variants: { set: variants }, stock, soldCount: { increment: qty } } });
        } else {
            if (p.trackStock && p.stock < qty) throw new ApiError(409, `${p.name}: only ${Math.max(p.stock, 0)} left in stock, cannot reopen this order`);
            await tx.product.update({ where: { id: productId }, data: { ...(p.trackStock && { stock: { decrement: qty } }), soldCount: { increment: qty } } });
        }
    }
};

const CLOSED: OrderStatusValue[] = ["CANCELLED", "RETURNED"];

const adminName = async (userId: string) => (await prisma.user.findUnique({ where: { id: userId }, select: { name: true } }))?.name ?? "Admin";

const setStatus = async (id: string, status: OrderStatusValue, note: string | null | undefined, userId: string, force = false) => {
    const by = await adminName(userId);
    const updated = await prisma.$transaction(async (tx) => {
        const order = await tx.order.findUnique({ where: { id } });
        if (!order) throw new ApiError(404, "Order not found");
        if (order.status === status) throw new ApiError(400, `Order is already ${status.toLowerCase()}`);
        if (!force && !NEXT[order.status].includes(status)) throw new ApiError(400, `Cannot change ${order.status.toLowerCase()} order to ${status.toLowerCase()}`);
        if ((CLOSED.includes(status) || force) && !note) throw new ApiError(400, "Please write the reason");

        // বাতিল ↔ ফেরত: stock আগেই ফেরত গেছে, কিছু করার নেই
        const wasClosed = CLOSED.includes(order.status);
        if (CLOSED.includes(status) && !wasClosed) await restock(tx, order);
        if (!CLOSED.includes(status) && wasClosed) await takeStock(tx, order);
        if (status === "CANCELLED" && !wasClosed) await couponService.release(tx, order.couponCode);
        const res = await tx.order.updateMany({
            where: { id, status: order.status },
            data: {
                status,
                history: { push: { status, note: force && !NEXT[order.status].includes(status) ? `Manual: ${note}` : (note ?? null), by, at: new Date() } },
                ...(status === "DELIVERED" && { deliveredAt: new Date(), ...(order.paymentMethod === "COD" && { paymentStatus: "PAID" as PaymentStatus, paidAt: new Date() }) }),
            },
        });
        if (!res.count) throw new ApiError(409, "Order was just updated. Please reload");
        return tx.order.findUniqueOrThrow({ where: { id } });
    });
    if (force || CLOSED.includes(status)) await revalidateFrontend(["products"]);
    if (status === "CONFIRMED" || status === "DELIVERED") void orderSms.notify(id, status);
    if (status === "DELIVERED") void orderEmail.notify(id, "DELIVERED");
    return updated;
};

// System/courier থেকে status বদল (admin ছাড়া): একই নিয়ম, stock/coupon ফেরতসহ
const systemSetStatus = async (id: string, status: OrderStatusValue, note: string, by: string) => {
    await prisma.$transaction(async (tx) => {
        const order = await tx.order.findUnique({ where: { id } });
        if (!order || order.status === status || !NEXT[order.status].includes(status)) return;
        if (status === "CANCELLED" || status === "RETURNED") await restock(tx, order);
        if (status === "CANCELLED") await couponService.release(tx, order.couponCode);
        await tx.order.updateMany({
            where: { id, status: order.status },
            data: {
                status,
                history: { push: { status, note, by, at: new Date() } },
                ...(status === "DELIVERED" && { deliveredAt: new Date(), ...(order.paymentMethod === "COD" && { paymentStatus: "PAID" as PaymentStatus, paidAt: new Date() }) }),
            },
        });
    });
    if (status === "CANCELLED" || status === "RETURNED") await revalidateFrontend(["products"]);
    if (status === "CONFIRMED" || status === "DELIVERED") void orderSms.notify(id, status);
    if (status === "DELIVERED") void orderEmail.notify(id, "DELIVERED");
};

const systemCancel = (id: string, note: string) => systemSetStatus(id, "CANCELLED", note, "System");

const setPayment = async (id: string, paymentStatus: PaymentStatus, transactionId: string | null | undefined) => {
    const order = await prisma.order.findUnique({ where: { id }, select: { id: true } });
    if (!order) throw new ApiError(404, "Order not found");
    return prisma.order.update({
        where: { id },
        data: { paymentStatus, ...(paymentStatus === "PAID" && { paidAt: new Date() }), ...(transactionId !== undefined && { transactionId }) },
    });
};

// ---------- Admin: নতুন order ----------

// Order বানানোর সময় product খোঁজা (ORDER_MANAGE-ই যথেষ্ট, PRODUCT_MANAGE লাগে না)
const searchProducts = async (q: string) => {
    const rows = await prisma.product.findMany({
        where: {
            status: { not: "ARCHIVED" },
            ...(q && { OR: [{ name: { contains: q, mode: "insensitive" } }, { sku: { contains: q, mode: "insensitive" } }] }),
        },
        orderBy: { updatedAt: "desc" },
        take: 20,
        select: { id: true, name: true, sku: true, status: true, images: true, options: true, variants: true, basePrice: true, discountPrice: true, stock: true, trackStock: true },
    });
    return rows.map((p) => ({
        id: p.id,
        name: p.name,
        sku: p.sku,
        status: p.status,
        image: p.images[0]?.url ?? null,
        price: p.discountPrice ?? p.basePrice,
        stock: p.stock,
        trackStock: p.trackStock,
        variants: p.variants
            .filter((v) => v.isActive)
            .map((v) => ({
                id: v.id,
                label: variantText(v.options),
                sku: v.sku,
                price: v.discountPrice ?? v.basePrice,
                stock: v.stock,
                image: p.images.find((img) => img.publicId === v.imageId)?.url ?? p.images[0]?.url ?? null,
            })),
        hasOptions: p.options.length > 0,
    }));
};

const adminCreate = async (payload: OrderAdminCreateInput, adminId: string) => {
    const [setting, by] = await Promise.all([getSettings(), adminName(adminId)]);
    const pickup = payload.delivery === "PICKUP";
    const deliveryMethod = pickup ? "PICKUP" : isInside(setting, payload.customer.district) ? "INSIDE" : "OUTSIDE";
    const customer = pickup
        ? { ...payload.customer, address: [setting.pickupLabel, setting.pickupAddress].filter(Boolean).join(": "), district: payload.customer.district || "Pickup" }
        : payload.customer;
    // এই নম্বরে customer account থাকলে order তার dashboard-এও দেখাবে
    const account = await prisma.user.findFirst({ where: { phone: payload.customer.phone, role: "CUSTOMER" }, select: { id: true } });

    const order = await prisma.$transaction(
        async (tx) => {
            const { lines } = await reserveLines(tx, payload.items, null);
            const subtotal = lines.reduce((s, l) => s + l.price * l.quantity, 0);
            const costTotal = lines.reduce((s, l) => s + (l.buyingPrice ?? 0) * l.quantity, 0);
            const auto = pickup ? { fee: 0, set: true } : quoteDelivery(setting, payload.customer.district, subtotal);
            const manualFee = payload.deliveryFee !== undefined && payload.deliveryFee !== null;
            const deliveryFee = manualFee ? payload.deliveryFee! : auto.fee;
            const giftWrapFee = payload.giftWrap ? setting.giftWrapPrice : 0;
            if (payload.discount > subtotal) throw new ApiError(400, "Discount cannot be more than the subtotal");
            const total = subtotal + deliveryFee + giftWrapFee - payload.discount;
            if (payload.advancePaid > total) throw new ApiError(400, "Advance cannot be more than the order total");
            const paid = payload.paymentStatus === "PAID";
            const now = new Date();

            return tx.order.create({
                data: {
                    orderNumber: await nextOrderNumber(tx),
                    userId: account?.id ?? null,
                    customer,
                    billing: null,
                    deliveryMethod,
                    giftWrap: payload.giftWrap,
                    giftWrapFee,
                    items: lines,
                    subtotal,
                    deliveryFee,
                    deliveryFeeSet: manualFee || auto.set,
                    discount: payload.discount,
                    total,
                    costTotal,
                    status: payload.status,
                    paymentMethod: payload.paymentMethod,
                    paymentStatus: payload.paymentStatus,
                    ...(paid && { paidAt: now }),
                    transactionId: payload.transactionId ?? null,
                    advancePaid: payload.advancePaid,
                    advanceNote: payload.advanceNote ?? null,
                    customerNote: payload.customerNote ?? null,
                    adminNote: payload.adminNote ?? null,
                    history: [
                        { status: "PENDING", by, at: now, note: "Created from admin panel" },
                        ...(payload.status === "CONFIRMED" ? [{ status: "CONFIRMED" as OrderStatus, by, at: now, note: null }] : []),
                    ],
                    ip: null,
                },
            });
        },
        { timeout: 15000 },
    );

    await revalidateFrontend(["products"]);
    if (payload.sendSms) {
        void orderSms.notify(order.id, payload.status === "CONFIRMED" ? "CONFIRMED" : "PLACED");
        void orderEmail.notify(order.id, "PLACED");
    }
    return order;
};

const update = async (id: string, payload: OrderUpdateInput, userId?: string) => {
    const order = await prisma.order.findUnique({ where: { id } });
    if (!order) throw new ApiError(404, "Order not found");
    const deliveryFee = payload.deliveryFee ?? order.deliveryFee;
    // payload.discount = coupon-এর বাইরে বাড়তি ছাড়
    const discount = payload.discount !== undefined ? order.couponDiscount + payload.discount : order.discount;
    if (discount > order.subtotal) throw new ApiError(400, "Discount cannot be more than the subtotal");
    const total = order.subtotal + deliveryFee + order.giftWrapFee - discount + order.paymentFee;
    const advancePaid = payload.advancePaid ?? order.advancePaid;
    if (advancePaid > total) throw new ApiError(400, "Advance cannot be more than the order total");

    // Customer: জেলা বদলালে ঢাকার ভিতরে/বাইরে আবার ঠিক হয় (pickup বাদে)
    let customer = order.customer;
    let deliveryMethod = order.deliveryMethod;
    if (payload.customer) {
        customer = { ...order.customer, ...payload.customer, email: payload.customer.email ?? null, thana: payload.customer.thana ?? null };
        if (deliveryMethod !== "PICKUP") deliveryMethod = isInside(await getSettings(), customer.district) ? "INSIDE" : "OUTSIDE";
    }

    // কী বদলাল, history-তে রাখি
    const money = (v: number) => `৳${Math.round(v)}`;
    const changes = [
        payload.customer &&
            (["name", "phone", "email", "address", "district", "thana"] as const).some((k) => (payload.customer![k] ?? null) !== (order.customer[k] ?? null)) &&
            "customer info",
        payload.deliveryFee !== undefined && deliveryFee !== order.deliveryFee && `delivery ${money(order.deliveryFee)} → ${money(deliveryFee)}`,
        discount !== order.discount && `discount ${money(order.discount)} → ${money(discount)}`,
        advancePaid !== order.advancePaid && `advance ${money(order.advancePaid)} → ${money(advancePaid)}`,
    ].filter(Boolean);
    const by = userId ? await adminName(userId) : "Admin";

    return prisma.order.update({
        where: { id },
        data: {
            customer,
            deliveryMethod,
            deliveryFee,
            discount,
            total,
            advancePaid,
            ...(payload.advanceNote !== undefined && { advanceNote: payload.advanceNote }),
            ...(payload.deliveryFee !== undefined && { deliveryFeeSet: true }),
            ...(payload.courier !== undefined && { courier: payload.courier }),
            ...(payload.trackingCode !== undefined && { trackingCode: payload.trackingCode }),
            ...(payload.adminNote !== undefined && { adminNote: payload.adminNote }),
            ...(changes.length && { history: { push: { status: order.status, note: `Edited: ${changes.join(", ")}`, by, at: new Date() } } }),
        },
    });
};

const PHOTO_DELETABLE: OrderStatusValue[] = ["DELIVERED", "CANCELLED", "RETURNED"];

// Delivered/Cancelled/Returned হওয়ার পর customer-এর পাঠানো ছবি মুছে জায়গা খালি করা (publicId না দিলে সব)
const deleteCustomerImages = async (id: string, publicId: string | undefined, userId: string) => {
    const order = await prisma.order.findUnique({ where: { id } });
    if (!order) throw new ApiError(404, "Order not found");
    if (!PHOTO_DELETABLE.includes(order.status)) throw new ApiError(400, "Customer photos can be deleted only after the order is delivered, cancelled or returned");

    const removed: string[] = [];
    const items = order.items.map((l) => {
        if (!l.customization) return l;
        const keep = l.customization.images.filter((img) => {
            const drop = !publicId || img.publicId === publicId;
            if (drop) removed.push(img.publicId);
            return !drop;
        });
        return { ...l, customization: { ...l.customization, images: keep } };
    });
    if (!removed.length) throw new ApiError(404, "Photo not found");

    const by = await adminName(userId);
    const updated = await prisma.order.update({
        where: { id },
        data: { items, history: { push: { status: order.status, note: `Deleted ${removed.length} customer photo${removed.length > 1 ? "s" : ""}`, by, at: new Date() } } },
    });
    // DB ঠিক হওয়ার পরে disk থেকে মুছি; ফাইল আগেই না থাকলেও সমস্যা নেই
    await Promise.allSettled(removed.map((key) => fileUploader.deleteImage(key)));
    return { removed: removed.length, order: updated };
};

export const orderService = {
    deleteCustomerImages,
    getCheckoutSettings,
    getSettings,
    updateSettings,
    create,
    adminCreate,
    searchProducts,
    track,
    getMine,
    getAllForAdmin,
    getByIdForAdmin,
    setStatus,
    systemSetStatus,
    systemCancel,
    setPayment,
    update,
    NEXT,
};
