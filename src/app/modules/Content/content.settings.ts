import { Prisma } from "@prisma/client";
import { prisma } from "../../shared/prisma";
import { revalidateFrontend } from "../../utils/revalidateFrontend";
import { ContentConfig, contentConfigSchema } from "./content.validation";

const KEY = "main";

export const DEFAULT_CONTENT: ContentConfig = {
    support: {
        title: "Support",
        subtitle: "যেকোনো প্রশ্ন, অর্ডার বা সমস্যার জন্য আমাদের সাথে যোগাযোগ করুন",
        hoursTitle: "Business Hours",
        hours: "",
        phone: "",
        whatsapp: "",
        location: "",
        mapUrl: "",
        contactInfo: "",
        formTitle: "Send us a message",
        termsUrl: "/terms",
    },
    blog: {
        title: "Blog",
        subtitle: "",
        noticeEnabled: true,
        noticeTitle: "নোটিশ",
        relatedOnList: true,
        relatedSidebar: true,
        relatedBottom: true,
        recommendEnabled: true,
    },
    works: { title: "Our Recent Work", subtitle: "", showOnHome: true },
    clients: { title: "Our Clients", subtitle: "" },
    faq: {
        title: "Frequently Asked Questions",
        subtitle: "অর্ডার, ডেলিভারি আর পেমেন্ট নিয়ে সাধারণ প্রশ্নের উত্তর",
        items: [
            { question: "কীভাবে অর্ডার করবো?", answer: "পছন্দের পণ্য খুলে ছবি/নাম/ডিজাইন দিন, Add to Cart চাপুন, তারপর Checkout-এ নাম, মোবাইল নম্বর আর ঠিকানা দিয়ে অর্ডার করুন।" },
            { question: "ডেলিভারি পেতে কতদিন লাগে?", answer: "পার্সোনালাইজড পণ্য তৈরি করতে ১–২ কার্যদিবস লাগে। এরপর ঢাকার ভিতরে ১–২ দিন, ঢাকার বাইরে ২–৪ দিনে পৌঁছে যায়।" },
            { question: "ডেলিভারি চার্জ কত?", answer: "এলাকা অনুযায়ী চার্জ checkout-এ দেখানো হয়। নির্দিষ্ট পরিমাণের বেশি অর্ডারে ফ্রি ডেলিভারি থাকতে পারে।" },
            { question: "কীভাবে পেমেন্ট করবো?", answer: "ক্যাশ অন ডেলিভারি, অথবা বিকাশ ও নগদে অনলাইন পেমেন্ট করতে পারবেন।" },
            { question: "আমার অর্ডার কোথায় আছে কীভাবে জানবো?", answer: "Track Order পেজে অর্ডার নম্বর দিলেই অর্ডারের অবস্থা আর courier-এর tracking দেখতে পাবেন।" },
            { question: "পণ্য ভাঙা বা ভুল এলে কী করবো?", answer: "হাতে পাওয়ার ২৪ ঘণ্টার মধ্যে ছবি বা ভিডিওসহ Support পেজ থেকে জানান। আমরা বদলে দেবো বা টাকা ফেরত দেবো।" },
            { question: "কর্পোরেট বা বেশি পরিমাণে অর্ডার করা যায়?", answer: "হ্যাঁ। লোগোসহ মগ, টি-শার্ট, ডায়েরি, গিফট বক্স ইত্যাদি বেশি পরিমাণে বানাই। দাম জানতে Support পেজ থেকে যোগাযোগ করুন।" },
        ],
    },
};

// পুরনো document-এ নতুন field না থাকলে default বসে; ভুল মান থাকলে পুরোটা default
const normalize = (raw: unknown): ContentConfig => {
    const r = (raw ?? {}) as Partial<Record<keyof ContentConfig, object>>;
    const merged = {
        support: { ...DEFAULT_CONTENT.support, ...r.support },
        blog: { ...DEFAULT_CONTENT.blog, ...r.blog },
        works: { ...DEFAULT_CONTENT.works, ...r.works },
        clients: { ...DEFAULT_CONTENT.clients, ...r.clients },
        faq: { ...DEFAULT_CONTENT.faq, ...r.faq },
    };
    const parsed = contentConfigSchema.safeParse(merged);
    return parsed.success ? parsed.data : DEFAULT_CONTENT;
};

const get = async (): Promise<ContentConfig> => {
    const row = await prisma.contentSetting.findUnique({ where: { key: KEY } });
    return normalize(row?.config);
};

// শুধু যে section পাঠানো হয়েছে সেটা বদলায়
const update = async (payload: Partial<ContentConfig>) => {
    const current = await get();
    const next = { ...current, ...payload };
    await prisma.contentSetting.upsert({
        where: { key: KEY },
        create: { key: KEY, config: next as Prisma.InputJsonValue },
        update: { config: next as Prisma.InputJsonValue },
    });
    await revalidateFrontend(["content"]);
    return next;
};

export const contentSettings = { get, update };
