import { z } from "zod";

const objectId = z.string().regex(/^[a-f\d]{24}$/i, "Invalid id");
const text = (max: number) => z.string().trim().max(max);
// /path বা http(s) link; ফাঁকা চলবে
const link = z
    .string()
    .trim()
    .max(300)
    .refine((v) => v === "" || v.startsWith("/") || /^https?:\/\//i.test(v), "Use a link starting with / or https://");
const phoneText = z
    .string()
    .trim()
    .max(20)
    .refine((v) => v === "" || /^\+?[\d\s-]{6,20}$/.test(v), "Invalid phone number");

// ---------- Settings (/support, /blog, /recent-work, /clients-এর লেখা আর on/off) ----------

export const contentConfigSchema = z.object({
    support: z.object({
        title: text(80).min(2),
        subtitle: text(200),
        hoursTitle: text(60).min(2),
        // প্রতি লাইনে একটা সময় (যেমন "Saturday – Thursday: 10:00 AM – 10:00 PM")
        hours: text(500),
        phone: phoneText,
        whatsapp: phoneText,
        location: text(300),
        mapUrl: link,
        // Admin TXT file upload করলে তার লেখা এখানে আসে (plain text, HTML নয়)
        contactInfo: text(10_000),
        formTitle: text(80).min(2),
        termsUrl: link,
    }),
    blog: z.object({
        title: text(80).min(2),
        subtitle: text(200),
        noticeEnabled: z.boolean(),
        noticeTitle: text(40).min(2),
        relatedOnList: z.boolean(),
        relatedSidebar: z.boolean(),
        relatedBottom: z.boolean(),
        recommendEnabled: z.boolean(),
    }),
    works: z.object({ title: text(80).min(2), subtitle: text(200), showOnHome: z.boolean() }),
    clients: z.object({ title: text(80).min(2), subtitle: text(200) }),
    // FAQ page: প্রশ্ন-উত্তর (উত্তর plain text, লাইন ভাঙা থাকে)
    faq: z.object({
        title: text(80).min(2),
        subtitle: text(200),
        items: z.array(z.object({ question: text(200).min(3, "Question is too short"), answer: text(3000).min(1, "Answer is required") })).max(100),
    }),
});
export type ContentConfig = z.infer<typeof contentConfigSchema>;
const settingsUpdate = contentConfigSchema.partial();

// ---------- Contact form ----------

const contactCreate = z.object({
    name: text(60).min(2, "Please write your name"),
    email: z.email("Invalid email").trim().toLowerCase().max(120),
    phone: z
        .string({ error: "Mobile number is required" })
        .trim()
        .transform((v) => {
            const d = v.replace(/\D/g, "");
            return d.startsWith("880") ? `0${d.slice(3)}` : d;
        })
        .refine((v) => /^01[3-9]\d{8}$/.test(v), "Invalid mobile number"),
    message: text(2000).min(5, "Message is too short"),
    acceptTerms: z.literal(true, { error: "Please accept the terms & conditions" }),
    // Bot ধরার ফাঁদ: মানুষ এটা দেখে না, তাই ফাঁকা থাকে
    website: z.string().max(0).optional(),
});
const contactStatus = z.object({ status: z.enum(["NEW", "READ", "REPLIED"]) });
const contactQuery = z.object({
    status: z.enum(["NEW", "READ", "REPLIED"]).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
});

// ---------- Recent work ----------

const workBase = {
    title: text(120).min(2, "Title is required"),
    description: text(500).optional(),
    href: link.optional(),
    isActive: z.boolean().optional(),
};
// images: [{ ref: "new:0" } | { ref: "existing:<publicId>" }] এই ক্রমে gallery
const imageRefs = z
    .array(z.object({ ref: z.string().regex(/^(new:\d+|existing:[\w/.-]+)$/, "Invalid image") }))
    .min(1, "Add at least one image")
    .max(20, "At most 20 images");
const workCreate = z.object({ ...workBase, images: imageRefs });
const workUpdate = z.object({ ...workBase, images: imageRefs }).partial();

// Video: শুধু YouTube, Facebook, Vimeo-র link
const videoUrl = z
    .string()
    .trim()
    .max(500)
    .refine((v) => /^https:\/\/([\w-]+\.)*(youtube\.com|youtu\.be|facebook\.com|fb\.watch|vimeo\.com)\//i.test(v), "Use a YouTube, Facebook or Vimeo video link");
const videoBase = { title: text(120).min(2, "Title is required"), url: videoUrl, isActive: z.boolean().optional(), removeThumbnail: z.boolean().optional() };
const videoCreate = z.object(videoBase).omit({ removeThumbnail: true });
const videoUpdate = z.object(videoBase).partial();

// ---------- Clients ----------

const clientBase = { name: text(80).min(2, "Name is required"), website: link.optional(), isActive: z.boolean().optional() };
const clientCreate = z.object(clientBase);
const clientUpdate = z.object(clientBase).partial();

const reorder = z.object({ ids: z.array(objectId).min(1).max(500) });

// ---------- Blog ----------

const slug = z
    .string({ error: "Slug is required" })
    .trim()
    .toLowerCase()
    .min(2, "Slug is too short")
    .max(100)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug can only have letters, numbers and dashes");

const postBase = {
    title: text(160).min(2, "Title is required"),
    slug,
    excerpt: text(400).optional(),
    content: z.string().max(300_000, "Content is too long"),
    categoryId: objectId.nullable().optional(),
    isPublished: z.boolean().optional(),
    metaTitle: text(70).optional(),
    metaDescription: text(160).optional(),
    removeCover: z.boolean().optional(),
};
const postCreate = z.object(postBase);
const postUpdate = z.object(postBase).partial();

const blogCategory = z.object({ name: text(60).min(2, "Name is required"), slug: slug.optional() });

const notice = z.object({ title: text(160).min(2, "Title is required"), description: text(2000).optional(), isActive: z.boolean().optional() });
const noticeUpdate = notice.partial();

const blogListQuery = z.object({
    category: z.string().trim().toLowerCase().max(100).optional(),
    q: z.string().trim().max(80).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(10),
});
const adminPostQuery = z.object({
    q: z.string().trim().max(80).optional(),
    categoryId: objectId.optional(),
    status: z.enum(["published", "draft"]).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
});

const idParam = z.object({ id: objectId });
const slugParam = z.object({ slug: z.string().trim().toLowerCase().min(1).max(100) });

export const contentValidation = {
    settingsUpdate,
    contactCreate,
    contactStatus,
    contactQuery,
    workCreate,
    workUpdate,
    videoCreate,
    videoUpdate,
    clientCreate,
    clientUpdate,
    reorder,
    postCreate,
    postUpdate,
    blogCategory,
    notice,
    noticeUpdate,
    blogListQuery,
    adminPostQuery,
    idParam,
    slugParam,
};

export type ContactCreateInput = z.infer<typeof contactCreate>;
export type WorkCreateInput = z.infer<typeof workCreate>;
export type WorkUpdateInput = z.infer<typeof workUpdate>;
export type VideoCreateInput = z.infer<typeof videoCreate>;
export type VideoUpdateInput = z.infer<typeof videoUpdate>;
export type ClientCreateInput = z.infer<typeof clientCreate>;
export type ClientUpdateInput = z.infer<typeof clientUpdate>;
export type PostCreateInput = z.infer<typeof postCreate>;
export type PostUpdateInput = z.infer<typeof postUpdate>;
export type BlogCategoryInput = z.infer<typeof blogCategory>;
export type NoticeInput = z.infer<typeof notice>;
export type NoticeUpdateInput = z.infer<typeof noticeUpdate>;
export type BlogListQuery = z.infer<typeof blogListQuery>;
export type AdminPostQuery = z.infer<typeof adminPostQuery>;
