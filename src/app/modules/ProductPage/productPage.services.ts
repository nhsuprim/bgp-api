import crypto from "crypto";
import { prisma } from "../../shared/prisma";
import { revalidateFrontend } from "../../utils/revalidateFrontend";
import { cleanHtml } from "../../utils/cleanHtml";
import { ProductPageUpdateInput } from "./productPage.validation";

const KEY = "main";

// প্রথমবারের customization (Design option-গুলো client-এর দেওয়া screenshot থেকে); category admin বাছাই করবেন
const DEFAULT_CUSTOMIZATION = {
    categoryIds: [] as string[],
    imageEnabled: true,
    imageLabel: "Upload your images",
    imageMax: 5,
    imageRequired: false,
    textEnabled: true,
    textLabel: "Additional text",
    textRequired: false,
    designEnabled: true,
    designLabel: "Design",
    designRequired: true,
    designOptions: ["Do not need the confirmation, please proceed with your best.", "Please send the design before final printing. (48 Hours Extra Needed)"],
};

// প্রথমবার: একটা ফাঁকা "Delivery & Returns" section; লেখা admin দেবেন
const getOrCreate = async () => {
    const setting = await prisma.productPageSetting.upsert({
        where: { key: KEY },
        create: {
            key: KEY,
            sections: [{ key: crypto.randomUUID(), title: "Delivery & Returns", icon: "truck", content: "", isActive: true }],
            showShare: true,
            showReviews: true,
            floatingContact: true,
            customization: DEFAULT_CUSTOMIZATION,
        },
        update: {},
    });
    // আগের document-এ customization ছিল না
    if (!setting.customization) return prisma.productPageSetting.update({ where: { key: KEY }, data: { customization: DEFAULT_CUSTOMIZATION } });
    return setting;
};

// Public: চালু আর লেখা আছে এমন section
const getPublic = async () => {
    const { sections, messengerUrl, whatsappNumber, showShare, showReviews, floatingContact, customization } = await getOrCreate();
    return { sections: sections.filter((s) => s.isActive && s.content.trim()), messengerUrl, whatsappNumber, showShare, showReviews, floatingContact, customization };
};

const getForAdmin = () => getOrCreate();

const update = async (payload: ProductPageUpdateInput) => {
    await getOrCreate();
    const sections = payload.sections.map((s) => ({ ...s, key: s.key ?? crypto.randomUUID(), content: cleanHtml(s.content) }));
    const setting = await prisma.productPageSetting.update({
        where: { key: KEY },
        data: { ...payload, sections: { set: sections }, customization: { set: payload.customization } },
    });
    // customization বদলালে product page-গুলোও নতুন করে
    await revalidateFrontend(["product-page", "products"]);
    return setting;
};

export const productPageService = { getPublic, getForAdmin, update };
