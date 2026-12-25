import type { Prisma } from "@prisma/client";
import { prisma } from "../shared/prisma";
import { revalidateFrontend } from "./revalidateFrontend";
import { DEFAULT_SETTINGS } from "../modules/Settings/settings.defaults";
import type { SettingsConfig } from "../modules/Settings/settings.validation";
import { billService } from "../modules/Bill/bill.services";

// চালু থাকা site-এর database-এ একবারই বসে: footer-এর ঠিকানা/phone/copyright, invoice-এর ঠিকানা,
// আর bKash/Nagad Cash Out-এ charge 0। পরে admin থেকে বদলালে আর ছোঁয়া হয় না।
const KEY = "site-update-2026-12-24";
const ADDRESS = "88, West Dholaipar, Dhaka.";

export const applySiteUpdates = async () => {
    if (await prisma.counter.findUnique({ where: { key: KEY } })) return;

    const site = await prisma.siteSetting.findUnique({ where: { key: "main" }, select: { config: true } });
    if (site) {
        const config = { ...(site.config as SettingsConfig), contact: DEFAULT_SETTINGS.contact, copyright: DEFAULT_SETTINGS.copyright };
        await prisma.siteSetting.update({ where: { key: "main" }, data: { config } });
    }
    if (await prisma.billSetting.count({ where: { key: "main" } })) {
        const bill = await billService.getSettings();
        const config = { ...bill, company: { ...bill.company, address: ADDRESS } } as unknown as Prisma.InputJsonValue;
        await prisma.billSetting.update({ where: { key: "main" }, data: { config } });
    }
    await prisma.orderSetting.updateMany({ data: { bkashPersonalCharge: 0, nagadPersonalCharge: 0 } });

    await prisma.counter.create({ data: { key: KEY, value: 1 } });
    await revalidateFrontend(["settings", "order-settings"]);
};
