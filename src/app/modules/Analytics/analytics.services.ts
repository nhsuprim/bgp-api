import { prisma } from "../../shared/prisma";
import { dhakaDate } from "../Order/order.reports";
import { AnalyticsEvent } from "./analytics.validation";

// Product-এর দিনের view/add-to-cart এক বাড়ায় (Conversion funnel-এর জন্য)
const record = async ({ type, productId }: AnalyticsEvent) => {
    const exists = await prisma.product.count({ where: { id: productId, status: "ACTIVE" } });
    if (!exists) return;
    const day = dhakaDate(new Date());
    const field = type === "view" ? "views" : "addToCart";
    await prisma.productStat.upsert({
        where: { productId_day: { productId, day } },
        create: { productId, day, [field]: 1 },
        update: { [field]: { increment: 1 } },
    });
};

export const analyticsService = { record };
