import { prisma } from "../../shared/prisma";
import { fileUploader } from "../../helpers/fileUploaders";
import { revalidateFrontend } from "../../utils/revalidateFrontend";
import { DEFAULT_SETTINGS } from "./settings.defaults";
import { DEFAULT_SEO, SettingImage, SettingsUpdateInput } from "./settings.validation";

const KEY = "main";

type SettingFiles = Partial<Record<"headerLogo" | "footerLogo" | "favicon" | "ogImage", Express.Multer.File[]>>;

const select = {
    headerLogo: true,
    footerLogo: true,
    favicon: true,
    ogImage: true,
    config: true,
    updatedAt: true,
} as const;

// পুরনো setting-এ নতুন অংশ (যেমন seo) না থাকলে default বসিয়ে দিই
const withDefaults = <T extends { config: unknown }>(row: T): T => {
    const config = (row.config ?? {}) as Record<string, unknown>;
    return { ...row, config: { ...config, seo: { ...DEFAULT_SEO, ...((config.seo as object | undefined) ?? {}) } } };
};

// প্রথমবার ডাকলে default দিয়ে তৈরি হয়
const get = async () => {
    const existing = await prisma.siteSetting.findUnique({ where: { key: KEY }, select });
    if (existing) return withDefaults(existing);
    return prisma.siteSetting.create({ data: { key: KEY, config: DEFAULT_SETTINGS }, select });
};

const IMAGE_FIELDS = [
    { field: "headerLogo", publicId: "headerLogoPublicId", remove: "removeHeaderLogo", width: 600, format: "webp" },
    { field: "footerLogo", publicId: "footerLogoPublicId", remove: "removeFooterLogo", width: 600, format: "webp" },
    // favicon png রাখি, সব browser-এ চলে
    { field: "favicon", publicId: "faviconPublicId", remove: "removeFavicon", width: 256, format: "png" },
    // Share-এর ছবি: 1200×630 ভালো
    { field: "ogImage", publicId: "ogImagePublicId", remove: "removeOgImage", width: 1200, format: "webp" },
] as const;

const update = async (payload: SettingsUpdateInput, files: SettingFiles = {}) => {
    await get();
    const current = await prisma.siteSetting.findUniqueOrThrow({ where: { key: KEY } });

    const data: Record<string, unknown> = { config: payload.config };
    const oldPublicIds: (string | null)[] = [];

    for (const { field, publicId, remove, width, format } of IMAGE_FIELDS) {
        const file = files[field]?.[0];
        if (file) {
            const uploaded = await fileUploader.uploadImage(file, { folder: "settings", maxWidth: width, format });
            data[field] = uploaded.url;
            data[publicId] = uploaded.publicId;
            oldPublicIds.push(current[publicId]);
        } else if (payload[remove]) {
            data[field] = null;
            data[publicId] = null;
            oldPublicIds.push(current[publicId]);
        }
    }

    const updated = await prisma.siteSetting.update({ where: { key: KEY }, data, select });

    // পুরনো ছবি মুছি ও frontend cache রিফ্রেশ
    await Promise.allSettled([...oldPublicIds.map((id) => fileUploader.deleteImage(id)), revalidateFrontend(["settings"])]);
    return updated;
};

// একটা logo/favicon সাথে সাথে মুছে ফেলা (admin-এর Delete button)
const removeImage = async (field: SettingImage) => {
    await get();
    const { publicId } = IMAGE_FIELDS.find((f) => f.field === field)!;
    const current = await prisma.siteSetting.findUniqueOrThrow({ where: { key: KEY } });
    const oldPublicId = current[publicId];

    const updated = withDefaults(await prisma.siteSetting.update({ where: { key: KEY }, data: { [field]: null, [publicId]: null }, select }));
    await Promise.allSettled([fileUploader.deleteImage(oldPublicId), revalidateFrontend(["settings"])]);
    return updated;
};

export const settingsService = { get, update, removeImage };
