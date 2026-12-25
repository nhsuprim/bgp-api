import { prisma } from "../../shared/prisma";
import { cleanHtml } from "../../utils/cleanHtml";

// Footer-এর link গুলোর জন্য শুরুর page। একবারই বানানো হয়; admin পরে Pages থেকে বদলাবেন বা মুছবেন।
// (মুছে ফেললে আবার ফিরে আসবে না: কোন slug আগে বানানো হয়েছিল তা ContentSetting-এ মনে রাখি)
const DEFAULT_PAGES: { slug: string; title: string; metaDescription: string; content: string }[] = [
    {
        slug: "about",
        title: "About Us",
        metaDescription: "bgp.com.bd (Bangladesh Gift Portal): কাস্টম ও পার্সোনালাইজড উপহারের অনলাইন দোকান।",
        content: `<p><strong>bgp.com.bd (Bangladesh Gift Portal)</strong> একটি অনলাইন উপহারের দোকান। আমরা ছবি, নাম বা আপনার নিজের ডিজাইন দিয়ে মগ, টি-শার্ট, ফটো ফ্রেম, কুশন, ক্যালেন্ডারসহ নানা পার্সোনালাইজড উপহার তৈরি করি।</p>
<h2>আমরা যা করি</h2>
<ul><li>পার্সোনালাইজড উপহার: জন্মদিন, বিয়ে, বার্ষিকী, ভালোবাসা দিবস</li><li>কর্পোরেট গিফট: লোগোসহ মগ, ডায়েরি, টি-শার্ট, গিফট বক্স</li><li>স্পোর্টস জার্সি ও টিম আইটেম</li></ul>
<h2>কেন আমরা</h2>
<ul><li>নিজস্ব প্রিন্টিং, তাই মান নিয়ন্ত্রণ আমাদের হাতে</li><li>সারা বাংলাদেশে হোম ডেলিভারি, ক্যাশ অন ডেলিভারি</li><li>বিকাশ ও নগদে নিরাপদ অনলাইন পেমেন্ট</li></ul>
<p>যেকোনো প্রশ্নে <a href="/support">Support</a> পেজ থেকে আমাদের সাথে যোগাযোগ করুন।</p>`,
    },
    {
        slug: "delivery-information",
        title: "Delivery Information",
        metaDescription: "ডেলিভারির সময়, চার্জ ও এলাকা সম্পর্কে তথ্য।",
        content: `<h2>ডেলিভারির সময়</h2>
<ul><li>পার্সোনালাইজড পণ্য তৈরি করতে সাধারণত ১–২ কার্যদিবস লাগে।</li><li>ঢাকার ভিতরে: পাঠানোর পর ১–২ দিন</li><li>ঢাকার বাইরে: পাঠানোর পর ২–৪ দিন</li></ul>
<h2>ডেলিভারি চার্জ</h2>
<p>চার্জ এলাকা অনুযায়ী checkout-এ দেখানো হয়। নির্দিষ্ট পরিমাণের বেশি অর্ডারে ফ্রি ডেলিভারি থাকতে পারে।</p>
<h2>অর্ডার ট্র্যাক করা</h2>
<p>অর্ডার নম্বর দিয়ে <a href="/track-order">Track Order</a> পেজে যেকোনো সময় অবস্থা দেখতে পারবেন। Courier-এ পাঠানো হলে tracking নম্বরও সেখানে দেখাবে।</p>
<h2>পণ্য হাতে পেলে</h2>
<p>ডেলিভারিম্যানের সামনে প্যাকেট খুলে পণ্য দেখে নিন। ভাঙা বা ভুল পণ্য পেলে সাথে সাথে আমাদের জানান।</p>`,
    },
    {
        slug: "return-policy",
        title: "Refund & Return Policy",
        metaDescription: "পণ্য ফেরত ও টাকা ফেরতের নিয়ম।",
        content: `<p>আপনার সন্তুষ্টি আমাদের কাছে সবচেয়ে গুরুত্বপূর্ণ। নিচের ক্ষেত্রে আমরা পণ্য বদলে দিই বা টাকা ফেরত দিই:</p>
<ul><li>ভাঙা, ক্ষতিগ্রস্ত বা প্রিন্টে ত্রুটিসহ পণ্য</li><li>অর্ডারের সাথে না মেলা (ভুল) পণ্য</li></ul>
<h2>কীভাবে জানাবেন</h2>
<p>পণ্য হাতে পাওয়ার ২৪ ঘণ্টার মধ্যে ছবি বা ভিডিওসহ <a href="/support">Support</a> পেজ থেকে জানান।</p>
<h2>যা ফেরত হয় না</h2>
<p>আপনার দেওয়া ছবি, নাম বা ডিজাইন দিয়ে তৈরি পার্সোনালাইজড পণ্য সঠিকভাবে তৈরি হলে মন পরিবর্তনের কারণে ফেরত নেওয়া হয় না।</p>
<h2>টাকা ফেরত</h2>
<p>যাচাইয়ের পর ৩–৭ কার্যদিবসের মধ্যে যে মাধ্যমে পেমেন্ট করেছিলেন (বিকাশ/নগদ) সেখানেই টাকা ফেরত দেওয়া হয়।</p>`,
    },
    {
        slug: "terms",
        title: "Terms & Conditions",
        metaDescription: "bgp.com.bd ব্যবহারের শর্তাবলি।",
        content: `<p>bgp.com.bd ব্যবহার ও অর্ডার করার মাধ্যমে আপনি নিচের শর্তগুলো মেনে নিচ্ছেন।</p>
<h2>অর্ডার ও দাম</h2>
<ul><li>সব দাম বাংলাদেশি টাকায় (৳)। দাম ও স্টক আগাম নোটিশ ছাড়া বদলাতে পারে।</li><li>অর্ডার নিশ্চিত হওয়ার আগে আমরা ফোনে যোগাযোগ করতে পারি।</li></ul>
<h2>আপনার দেওয়া ছবি ও লেখা</h2>
<p>আপনি যে ছবি, লোগো বা লেখা দেন তা ব্যবহারের অধিকার আপনার আছে বলে ধরে নেওয়া হয়। আপত্তিকর বা কপিরাইট ভাঙে এমন ডিজাইন আমরা প্রিন্ট না-ও করতে পারি।</p>
<h2>পেমেন্ট</h2>
<p>ক্যাশ অন ডেলিভারি, বিকাশ ও নগদ গ্রহণ করা হয়। অনলাইন পেমেন্ট সংশ্লিষ্ট গেটওয়ের মাধ্যমে নিরাপদে হয়; আমরা আপনার PIN বা পাসওয়ার্ড রাখি না।</p>
<h2>যোগাযোগ</h2>
<p>যেকোনো প্রশ্নে <a href="/support">Support</a> পেজ থেকে যোগাযোগ করুন।</p>`,
    },
    {
        slug: "privacy-policy",
        title: "Privacy Policy",
        metaDescription: "আপনার তথ্য আমরা কীভাবে ব্যবহার ও সুরক্ষা করি।",
        content: `<p>অর্ডার ডেলিভারির জন্য আমরা আপনার নাম, মোবাইল নম্বর, ঠিকানা ও ইমেইল সংগ্রহ করি।</p>
<ul><li>এই তথ্য শুধু অর্ডার প্রসেস, ডেলিভারি ও আপনার সাথে যোগাযোগে ব্যবহার হয়।</li><li>ডেলিভারির জন্য courier প্রতিষ্ঠানকে প্রয়োজনীয় তথ্য দেওয়া হয়।</li><li>আমরা আপনার তথ্য বিক্রি করি না।</li></ul>
<p>আপনার অ্যাকাউন্টের তথ্য মুছতে চাইলে <a href="/support">Support</a> পেজ থেকে জানান।</p>`,
    },
];

const MARK_KEY = "default-pages";

export const ensureDefaultPages = async () => {
    try {
        const mark = await prisma.contentSetting.findUnique({ where: { key: MARK_KEY } });
        const done = new Set<string>(Array.isArray((mark?.config as { slugs?: string[] } | null)?.slugs) ? (mark!.config as { slugs: string[] }).slugs : []);
        const todo = DEFAULT_PAGES.filter((p) => !done.has(p.slug));
        if (!todo.length) return;
        for (const p of todo) {
            const exists = await prisma.page.findUnique({ where: { slug: p.slug }, select: { id: true } });
            if (!exists) await prisma.page.create({ data: { ...p, content: cleanHtml(p.content), metaTitle: "", isPublished: true } });
            done.add(p.slug);
        }
        const config = { slugs: [...done] };
        await prisma.contentSetting.upsert({ where: { key: MARK_KEY }, create: { key: MARK_KEY, config }, update: { config } });
    } catch (error) {
        console.error("Default pages could not be created:", error);
    }
};
