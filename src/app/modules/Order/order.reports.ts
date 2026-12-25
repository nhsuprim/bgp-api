import { OrderStatus } from "@prisma/client";
import { prisma } from "../../shared/prisma";
import { ReportQuery } from "./order.validation";

// সব হিসাব Asia/Dhaka (UTC+6) দিন ধরে
const OFFSET = 6 * 60 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;
export const dhakaDate = (d: Date) => new Date(d.getTime() + OFFSET).toISOString().slice(0, 10);
const startOf = (date: string) => new Date(`${date}T00:00:00.000+06:00`);
const endOf = (date: string) => new Date(`${date}T23:59:59.999+06:00`);

// বাতিল/ফেরত order বিক্রিতে ধরা হয় না
const LOST: OrderStatus[] = ["CANCELLED", "RETURNED"];

const range = (query: ReportQuery) => {
    const to = query.to ?? dhakaDate(new Date());
    const from = query.from ?? dhakaDate(new Date(startOf(to).getTime() - 29 * DAY));
    return from <= to ? { from, to } : { from: to, to: from };
};

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);

// Sales report: বিক্রি, profit, status, top product, জেলা, পেমেন্ট, দিনভিত্তিক
const getSalesReport = async (query: ReportQuery) => {
    const { from, to } = range(query);
    const days = Math.round((startOf(to).getTime() - startOf(from).getTime()) / DAY) + 1;
    const prevTo = dhakaDate(new Date(startOf(from).getTime() - DAY));
    const prevFrom = dhakaDate(new Date(startOf(from).getTime() - days * DAY));

    const select = {
        status: true,
        subtotal: true,
        deliveryFee: true,
        discount: true,
        total: true,
        costTotal: true,
        paymentMethod: true,
        paymentStatus: true,
        createdAt: true,
        customer: true,
        items: true,
        userId: true,
    } as const;
    const [orders, prevOrders, categories] = await Promise.all([
        prisma.order.findMany({ where: { createdAt: { gte: startOf(from), lte: endOf(to) } }, select }),
        prisma.order.findMany({
            where: { createdAt: { gte: startOf(prevFrom), lte: endOf(prevTo) } },
            select: { status: true, subtotal: true, discount: true, total: true, costTotal: true },
        }),
        prisma.category.findMany({ select: { id: true, name: true, parentId: true } }),
    ]);

    const valid = orders.filter((o) => !LOST.includes(o.status));
    const sum = <T>(list: T[], fn: (x: T) => number) => list.reduce((s, x) => s + fn(x), 0);
    const profitOf = (o: { subtotal: number; discount: number; costTotal: number }) => o.subtotal - o.discount - o.costTotal;

    const sales = sum(valid, (o) => o.total);
    const productSales = sum(valid, (o) => o.subtotal - o.discount);
    const cost = sum(valid, (o) => o.costTotal);
    const profit = sum(valid, profitOf);
    const delivered = valid.filter((o) => o.status === "DELIVERED");
    const prevValid = prevOrders.filter((o) => !LOST.includes(o.status));
    const missingCostItems = sum(valid, (o) => o.items.filter((l) => l.buyingPrice === null).length);

    const summary = {
        orders: orders.length,
        validOrders: valid.length,
        sales,
        productSales,
        deliveryFees: sum(valid, (o) => o.deliveryFee),
        discounts: sum(valid, (o) => o.discount),
        cost,
        profit,
        margin: pct(profit, productSales),
        avgOrderValue: valid.length ? sales / valid.length : 0,
        itemsSold: sum(valid, (o) => sum(o.items, (l) => l.quantity)),
        deliveredSales: sum(delivered, (o) => o.total),
        deliveredProfit: sum(delivered, profitOf),
        collected: sum(
            valid.filter((o) => o.paymentStatus === "PAID"),
            (o) => o.total,
        ),
        cancelled: orders.filter((o) => o.status === "CANCELLED").length,
        returned: orders.filter((o) => o.status === "RETURNED").length,
        cancelRate: pct(orders.filter((o) => LOST.includes(o.status)).length, orders.length),
        customers: new Set(orders.map((o) => o.customer.phone)).size,
        missingCostItems,
        previous: { orders: prevOrders.length, sales: sum(prevValid, (o) => o.total), profit: sum(prevValid, profitOf) },
    };

    // দিনভিত্তিক (৯০ দিনের বেশি হলে মাসভিত্তিক)
    const monthly = days > 90;
    const bucket = (d: Date) => (monthly ? dhakaDate(d).slice(0, 7) : dhakaDate(d));
    const series = new Map<string, { date: string; orders: number; sales: number; profit: number }>();
    for (let t = startOf(from).getTime(); t <= startOf(to).getTime(); t += DAY) {
        const key = bucket(new Date(t));
        if (!series.has(key)) series.set(key, { date: key, orders: 0, sales: 0, profit: 0 });
    }
    for (const o of valid) {
        const row = series.get(bucket(o.createdAt));
        if (!row) continue;
        row.orders++;
        row.sales += o.total;
        row.profit += profitOf(o);
    }

    const byStatus = Object.values(OrderStatus).map((status) => {
        const list = orders.filter((o) => o.status === status);
        return { status, count: list.length, total: sum(list, (o) => o.total) };
    });

    // Top product: পরিমাণ, বিক্রি, profit
    const products = new Map<
        string,
        { productId: string; name: string; image: string | null; slug: string; quantity: number; sales: number; cost: number; profit: number; orders: number }
    >();
    const cats = new Map<string, { categoryId: string; name: string; quantity: number; sales: number; profit: number }>();
    const catById = new Map(categories.map((c) => [c.id, c]));
    for (const o of valid) {
        for (const l of o.items) {
            const lineSales = l.price * l.quantity;
            const lineCost = (l.buyingPrice ?? 0) * l.quantity;
            const p = products.get(l.productId) ?? { productId: l.productId, name: l.name, image: l.image, slug: l.slug, quantity: 0, sales: 0, cost: 0, profit: 0, orders: 0 };
            p.quantity += l.quantity;
            p.sales += lineSales;
            p.cost += lineCost;
            p.profit += lineSales - lineCost;
            p.orders++;
            products.set(l.productId, p);
            // Mother category ধরে যোগ
            const cat = catById.get(l.categoryId);
            const mother = cat?.parentId ? catById.get(cat.parentId) : cat;
            const key = mother?.id ?? "unknown";
            const c = cats.get(key) ?? { categoryId: key, name: mother?.name ?? "Other", quantity: 0, sales: 0, profit: 0 };
            c.quantity += l.quantity;
            c.sales += lineSales;
            c.profit += lineSales - lineCost;
            cats.set(key, c);
        }
    }

    const districts = new Map<string, { district: string; orders: number; sales: number }>();
    for (const o of valid) {
        const d = districts.get(o.customer.district) ?? { district: o.customer.district, orders: 0, sales: 0 };
        d.orders++;
        d.sales += o.total;
        districts.set(o.customer.district, d);
    }

    const byPayment = (["COD", "BKASH_PERSONAL", "NAGAD_PERSONAL", "ONLINE"] as const).map((method) => {
        const list = valid.filter((o) => o.paymentMethod === method);
        return { method, count: list.length, total: sum(list, (o) => o.total) };
    });

    return {
        range: { from, to, days, monthly },
        summary,
        series: [...series.values()],
        byStatus,
        topProducts: [...products.values()].sort((a, b) => b.sales - a.sales).slice(0, 10),
        byCategory: [...cats.values()].sort((a, b) => b.sales - a.sales),
        byDistrict: [...districts.values()].sort((a, b) => b.sales - a.sales).slice(0, 10),
        byPayment,
    };
};

// Conversion funnel: product প্রতি view → cart → কেনা
const getFunnel = async (query: ReportQuery) => {
    const { from, to } = range(query);
    const [stats, orders] = await Promise.all([
        prisma.productStat.findMany({ where: { day: { gte: from, lte: to } }, select: { productId: true, views: true, addToCart: true } }),
        prisma.order.findMany({ where: { createdAt: { gte: startOf(from), lte: endOf(to) }, status: { notIn: LOST } }, select: { items: true } }),
    ]);
    const rows = new Map<string, { productId: string; views: number; carts: number; purchases: number; quantity: number }>();
    const row = (id: string) => rows.get(id) ?? rows.set(id, { productId: id, views: 0, carts: 0, purchases: 0, quantity: 0 }).get(id)!;
    for (const s of stats) {
        const r = row(s.productId);
        r.views += s.views;
        r.carts += s.addToCart;
    }
    // Purchases = কয়টা order-এ product টা ছিল
    for (const o of orders) {
        for (const id of new Set(o.items.map((l) => l.productId))) row(id).purchases++;
        for (const l of o.items) row(l.productId).quantity += l.quantity;
    }
    const products = await prisma.product.findMany({ where: { id: { in: [...rows.keys()] } }, select: { id: true, name: true, slug: true, images: true } });
    const info = new Map(products.map((p) => [p.id, p]));
    const items = [...rows.values()]
        .filter((r) => info.has(r.productId))
        .map((r) => {
            const p = info.get(r.productId)!;
            return {
                ...r,
                name: p.name,
                slug: p.slug,
                image: p.images[0]?.url ?? null,
                viewToCart: pct(r.carts, r.views),
                cartToPurchase: pct(r.purchases, r.carts),
                viewToPurchase: pct(r.purchases, r.views),
            };
        })
        .sort((a, b) => b.views - a.views || b.purchases - a.purchases);
    const totals = items.reduce((t, r) => ({ views: t.views + r.views, carts: t.carts + r.carts, purchases: t.purchases + r.purchases }), { views: 0, carts: 0, purchases: 0 });
    return { range: { from, to }, totals: { ...totals, viewToCart: pct(totals.carts, totals.views), cartToPurchase: pct(totals.purchases, totals.carts) }, items };
};

// Admin overview-এর ছোট হিসাব: আজ, এই মাস, অপেক্ষমাণ order, কম stock
const getOverview = async () => {
    const today = dhakaDate(new Date());
    const month = `${today.slice(0, 7)}-01`;
    const [todayOrders, monthOrders, pending, lowStock, recent] = await Promise.all([
        prisma.order.findMany({ where: { createdAt: { gte: startOf(today) } }, select: { status: true, total: true, subtotal: true, discount: true, costTotal: true } }),
        prisma.order.findMany({ where: { createdAt: { gte: startOf(month) } }, select: { status: true, total: true, subtotal: true, discount: true, costTotal: true } }),
        prisma.order.count({ where: { status: { in: ["PENDING", "CONFIRMED", "PROCESSING"] } } }),
        prisma.product.findMany({
            where: { status: "ACTIVE", trackStock: true },
            select: { id: true, name: true, stock: true, lowStockAlert: true, images: true },
            orderBy: { stock: "asc" },
            take: 50,
        }),
        prisma.order.findMany({ orderBy: { createdAt: "desc" }, take: 6, select: { id: true, orderNumber: true, status: true, total: true, customer: true, createdAt: true } }),
    ]);
    const calc = (list: typeof todayOrders) => {
        const valid = list.filter((o) => !LOST.includes(o.status));
        return { orders: list.length, sales: valid.reduce((s, o) => s + o.total, 0), profit: valid.reduce((s, o) => s + o.subtotal - o.discount - o.costTotal, 0) };
    };
    return {
        today: calc(todayOrders),
        month: calc(monthOrders),
        pending,
        lowStock: lowStock
            .filter((p) => p.stock <= p.lowStockAlert)
            .slice(0, 6)
            .map(({ images, ...p }) => ({ ...p, image: images[0]?.url ?? null })),
        recent: recent.map(({ customer, ...o }) => ({ ...o, customerName: customer.name, district: customer.district })),
    };
};

export const orderReports = { getSalesReport, getFunnel, getOverview };
