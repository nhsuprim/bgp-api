import { z } from "zod";

const hex = z.string().regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, "Invalid color");
const href = z.string().trim().max(300);
const link = z.object({ label: z.string().trim().min(1, "Label is required").max(50), href });

export const SOCIAL_PLATFORMS = ["facebook", "x", "instagram", "youtube", "linkedin", "tiktok", "whatsapp", "pinterest", "google"] as const;
export const FEATURE_ICONS = ["send", "truck", "dollar", "lock", "gift", "headset", "shield", "clock", "star", "heart"] as const;
export const PAYMENT_METHODS = ["mastercard", "visa", "paypal", "amex", "bkash", "nagad", "rocket", "upay", "cod"] as const;

// Google/Bing/Meta-র verification code: শুধু content অংশ (পুরো <meta> tag দিলেও content বের করে নিই)
const verification = z
    .string()
    .trim()
    .max(300)
    .transform((v) => v.match(/content=["']([^"']+)["']/i)?.[1] ?? v)
    .refine((v) => /^[\w.\-=+/]*$/.test(v), "Only the code (letters and numbers)");

export const DEFAULT_SEO = {
    siteTitle: "bgp.com.bd | Bangladesh Gift Portal",
    description: "Bangladesh's trusted online gift shop. Send love to your dear ones, anywhere in Bangladesh.",
    keywords: "gift shop bangladesh, online gift, customized gift, birthday gift, bgp",
    googleVerification: "",
    bingVerification: "",
    facebookDomainVerification: "",
};

const seoSchema = z.object({
    siteTitle: z.string().trim().max(70).default(DEFAULT_SEO.siteTitle),
    description: z.string().trim().max(300).default(DEFAULT_SEO.description),
    keywords: z.string().trim().max(300).default(DEFAULT_SEO.keywords),
    googleVerification: verification.default(""),
    bingVerification: verification.default(""),
    facebookDomainVerification: verification.default(""),
});

export const settingsConfigSchema = z.object({
    topBar: z.object({
        leftLinks: z.array(link).max(6),
        rightLinks: z.array(link).max(4),
        phone: z.string().trim().max(30),
    }),
    contact: z.object({
        phone: z.string().trim().max(30),
        email: z.string().trim().max(100),
        address: z.string().trim().max(250),
    }),
    socialLinks: z.array(z.object({ platform: z.enum(SOCIAL_PLATFORMS), url: z.string().trim().max(300) })).max(10),
    features: z
        .array(
            z.object({
                icon: z.enum(FEATURE_ICONS),
                title: z.string().trim().min(1).max(40),
                subtitle: z.string().trim().max(80),
                color: hex,
            }),
        )
        .max(6),
    footerColumns: z.array(z.object({ title: z.string().trim().min(1).max(40), links: z.array(link).max(10) })).max(4),
    paymentMethods: z.array(z.enum(PAYMENT_METHODS)).max(10),
    copyright: z.string().trim().max(150),
    colors: z.object({ topBarBg: hex, footerBg: hex, accent: hex }),
    // SEO: পুরনো setting-এ নেই, তাই default দিয়ে ভরে
    seo: seoSchema.default(DEFAULT_SEO),
});

// PATCH: config পুরোটা পাঠাতে হবে (form থেকে), ছবি মুছতে remove flag
const update = z.object({
    config: settingsConfigSchema,
    removeHeaderLogo: z.boolean().optional(),
    removeFooterLogo: z.boolean().optional(),
    removeFavicon: z.boolean().optional(),
    removeOgImage: z.boolean().optional(),
});

export const SETTING_IMAGES = ["headerLogo", "footerLogo", "favicon", "ogImage"] as const;
export type SettingImage = (typeof SETTING_IMAGES)[number];

const imageParam = z.object({ field: z.enum(SETTING_IMAGES, { error: "Invalid image field" }) });

export const settingsValidation = { update, imageParam };

export type SettingsConfig = z.infer<typeof settingsConfigSchema>;
export type SettingsUpdateInput = z.infer<typeof update>;
