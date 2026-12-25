import { z } from "zod";

export const ORDER_STATUSES = ["PENDING", "CONFIRMED", "PROCESSING", "SHIPPED", "DELIVERED", "CANCELLED", "RETURNED"] as const;
export const PAYMENT_STATUSES = ["UNPAID", "PAID", "REFUNDED"] as const;
export const PAYMENT_METHODS = ["COD", "BKASH", "NAGAD", "ONLINE", "BKASH_PERSONAL", "NAGAD_PERSONAL"] as const;

const objectId = z.string().regex(/^[a-f\d]{24}$/i, "Invalid id");
const phone = z
    .string({ error: "Mobile number is required" })
    .trim()
    .transform((v) => {
        const d = v.replace(/\D/g, "");
        return d.startsWith("880") ? `0${d.slice(3)}` : d;
    })
    .refine((v) => /^01[3-9]\d{8}$/.test(v), "Use a valid mobile number like 01XXXXXXXXX");
const money = z.number().min(0).max(10_000_000);
const optionalText = (max: number) =>
    z
        .string()
        .trim()
        .max(max)
        .transform((v) => v || null)
        .nullish();

// Customer-এর আপলোড করা ছবি: শুধু আমাদের /uploads/customer/ থেকে
const customizationImage = z
    .object({
        url: z.url().max(400),
        publicId: z
            .string()
            .max(120)
            .regex(/^customer\/\d{4}-\d{2}\/[0-9a-f-]{36}\.webp$/, "Invalid image"),
    })
    .refine((v) => v.url.endsWith(`/uploads/${v.publicId}`), "Invalid image");

const line = z.object({
    productId: objectId,
    variantId: z.string().max(60).nullish(),
    quantity: z.number().int().min(1, "Quantity must be at least 1").max(1000),
    customization: z
        .object({
            images: z.array(customizationImage).max(5).default([]),
            text: z.string().trim().max(500).default(""),
            design: z.string().trim().max(150).nullish(),
        })
        .nullish(),
});

const email = z
    .union([z.literal(""), z.email("Invalid email").max(120)])
    .optional()
    .transform((v) => v || null);

export const DELIVERY_CHOICES = ["HOME", "PICKUP"] as const;

const create = z
    .object({
        items: z.array(line).min(1, "Your cart is empty").max(50, "Too many items"),
        // যে পাবে (courier এই ঠিকানায় যায়)। Pickup হলে ঠিকানা লাগে না
        customer: z.object({
            name: z.string({ error: "Name is required" }).trim().min(2, "Name is too short").max(60),
            phone,
            email,
            address: z.string().trim().max(250).default(""),
            district: z.string().trim().max(40).default(""),
            thana: optionalText(60),
        }),
        // "Ship to different address": যিনি কিনছেন
        billing: z
            .object({
                name: z.string({ error: "Name is required" }).trim().min(2, "Name is too short").max(60),
                phone,
                email,
                address: optionalText(250),
            })
            .nullish(),
        delivery: z.enum(DELIVERY_CHOICES).default("HOME"),
        giftWrap: z.boolean().default(false),
        paymentMethod: z.enum(PAYMENT_METHODS).default("COD"),
        transactionId: optionalText(60),
        // bKash personal: যে নম্বর থেকে টাকা পাঠানো হয়েছে
        payerNumber: z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), phone.optional()),
        couponCode: z
            .string()
            .trim()
            .toUpperCase()
            .max(30)
            .optional()
            .transform((v) => v || null),
        note: optionalText(500),
    })
    .superRefine((v, ctx) => {
        if (v.paymentMethod === "BKASH_PERSONAL" || v.paymentMethod === "NAGAD_PERSONAL") {
            const name = v.paymentMethod === "BKASH_PERSONAL" ? "bKash" : "Nagad";
            if (!v.payerNumber) ctx.addIssue({ code: "custom", path: ["payerNumber"], message: `Enter the ${name} number you paid from` });
            if (!v.transactionId || v.transactionId.length < 6) ctx.addIssue({ code: "custom", path: ["transactionId"], message: `Enter the ${name} Transaction ID` });
        }
        if (v.delivery === "PICKUP") return;
        if (v.customer.address.length < 5) ctx.addIssue({ code: "custom", path: ["customer", "address"], message: "Please write the full address" });
        if (v.customer.district.length < 2) ctx.addIssue({ code: "custom", path: ["customer", "district"], message: "District is required" });
    });

// Admin panel থেকে order (ফোন/Facebook/দোকানে আসা customer)
export const ADMIN_PAYMENT_METHODS = ["COD", "ONLINE", "BKASH_PERSONAL", "NAGAD_PERSONAL"] as const;
const adminLine = z.object({
    productId: objectId,
    variantId: z.string().max(60).nullish(),
    quantity: z.number().int().min(1, "Quantity must be at least 1").max(1000),
    // না দিলে product-এর এখনকার দাম
    price: money.nullish(),
    // Customization/বাড়তি লেখা (যেমন নাম প্রিন্ট)
    note: optionalText(500),
});
const adminCreate = z
    .object({
        items: z.array(adminLine).min(1, "Add at least one product").max(50, "Too many items"),
        customer: z.object({
            name: z.string({ error: "Name is required" }).trim().min(2, "Name is too short").max(60),
            phone,
            email,
            address: z.string().trim().max(250).default(""),
            district: z.string().trim().max(40).default(""),
            thana: optionalText(60),
        }),
        delivery: z.enum(DELIVERY_CHOICES).default("HOME"),
        giftWrap: z.boolean().default(false),
        paymentMethod: z.enum(ADMIN_PAYMENT_METHODS).default("COD"),
        paymentStatus: z.enum(["UNPAID", "PAID"]).default("UNPAID"),
        transactionId: optionalText(60),
        // না দিলে checkout-এর নিয়মে (ঢাকার ভিতরে/বাইরে)
        deliveryFee: money.nullish(),
        discount: money.default(0),
        advancePaid: money.default(0),
        advanceNote: optionalText(200),
        status: z.enum(["PENDING", "CONFIRMED"]).default("CONFIRMED"),
        customerNote: optionalText(500),
        adminNote: optionalText(1000),
        sendSms: z.boolean().default(true),
    })
    .superRefine((v, ctx) => {
        if (v.delivery === "PICKUP") return;
        if (v.customer.address.length < 5) ctx.addIssue({ code: "custom", path: ["customer", "address"], message: "Please write the full address" });
        if (v.customer.district.length < 2) ctx.addIssue({ code: "custom", path: ["customer", "district"], message: "District is required" });
    });

const productSearch = z.object({ q: z.string().trim().max(60).default("") });

// শুধু order number দিলেই চলে; মোবাইলও মিললে পুরো ঠিকানা দেখায়
const track = z.object({
    orderNumber: z.string({ error: "Order number is required" }).trim().toUpperCase().min(4, "Invalid order number").max(30),
    phone: z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), phone.optional()),
});

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");

const adminListQuery = z.object({
    q: z.string().trim().max(60).optional(),
    status: z.enum(ORDER_STATUSES).optional(),
    paymentStatus: z.enum(PAYMENT_STATUSES).optional(),
    paymentMethod: z.enum(PAYMENT_METHODS).optional(),
    from: dateStr.optional(),
    to: dateStr.optional(),
    page: z.coerce.number().int().min(1).max(1000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
});

// force: admin নিজে যেকোনো status-এ নিতে চাইলে (ভুল ঠিক করা, courier-এর আগে/পরে)
const statusBody = z.object({ status: z.enum(ORDER_STATUSES, { error: "Invalid status" }), note: optionalText(300), force: z.boolean().default(false) });
const paymentBody = z.object({ paymentStatus: z.enum(PAYMENT_STATUSES, { error: "Invalid payment status" }), transactionId: optionalText(60) });
const updateBody = z.object({
    // Customer-এর তথ্য ঠিক করা (যে পাবে)
    customer: z
        .object({
            name: z.string().trim().min(2, "Name is too short").max(60),
            phone,
            email: z
                .string()
                .trim()
                .max(120)
                .refine((v) => !v || /^\S+@\S+\.\S+$/.test(v), "Invalid email")
                .transform((v) => v || null)
                .nullish(),
            address: z.string().trim().min(3, "Please write the address").max(250),
            district: z.string().trim().min(2, "District is required").max(40),
            thana: optionalText(60),
        })
        .optional(),
    // অগ্রিম নেওয়া টাকা আর কীভাবে (যেমন bKash TrxID)
    advancePaid: money.optional(),
    advanceNote: optionalText(200),
    deliveryFee: money.optional(),
    // coupon-এর বাইরে admin-এর বাড়তি ছাড়
    discount: money.optional(),
    courier: optionalText(60),
    trackingCode: optionalText(80),
    adminNote: optionalText(1000),
});

const walletNumber = (name: string) =>
    z
        .string()
        .trim()
        .transform((v) => v.replace(/[^\d]/g, ""))
        .refine((v) => v === "" || /^01[3-9]\d{8}$/.test(v), `Use a valid ${name} number like 01XXXXXXXXX`);

const settings = z
    .object({
        insideDhakaCharge: money.nullable(),
        outsideDhakaCharge: money.nullable(),
        freeDeliveryMin: money.nullable(),
        insideDistricts: z.array(z.string().trim().min(2).max(40)).max(64),
        codEnabled: z.boolean(),
        onlineEnabled: z.boolean(),
        onlineLabel: z.string().trim().min(2).max(40),
        onlineInstructions: z.string().trim().max(1000),
        codInsideOnly: z.boolean(),
        bkashPersonalEnabled: z.boolean(),
        bkashPersonalNumber: walletNumber("bKash"),
        bkashPersonalCharge: z.number().min(0).max(10),
        nagadPersonalEnabled: z.boolean(),
        nagadPersonalNumber: walletNumber("Nagad"),
        nagadPersonalCharge: z.number().min(0).max(10),
        pickupEnabled: z.boolean(),
        pickupLabel: z.string().trim().min(2).max(60),
        pickupAddress: z.string().trim().max(250),
        giftWrapEnabled: z.boolean(),
        giftWrapLabel: z.string().trim().min(2).max(60),
        giftWrapPrice: money,
    })
    .refine((v) => !v.bkashPersonalEnabled || v.bkashPersonalNumber, { message: "Enter the bKash number", path: ["bkashPersonalNumber"] })
    .refine((v) => !v.nagadPersonalEnabled || v.nagadPersonalNumber, { message: "Enter the Nagad number", path: ["nagadPersonalNumber"] });

const reportQuery = z.object({ from: dateStr.optional(), to: dateStr.optional() });

const idParam = z.object({ id: objectId });
// Customer-এর ছবি মোছা: publicId দিলে একটা, না দিলে সবগুলো
const customerImagesBody = z.object({ publicId: z.string().trim().min(1).max(200).optional() });
const numberParam = z.object({ orderNumber: z.string().trim().toUpperCase().min(4).max(30) });

export const orderValidation = { create, adminCreate, productSearch, track, adminListQuery, statusBody, paymentBody, updateBody, settings, reportQuery, idParam, numberParam, customerImagesBody };

export type OrderCreateInput = z.infer<typeof create>;
export type OrderAdminCreateInput = z.infer<typeof adminCreate>;
export type OrderAdminListQuery = z.infer<typeof adminListQuery>;
export type OrderUpdateInput = z.infer<typeof updateBody>;
export type OrderSettingsInput = z.infer<typeof settings>;
export type ReportQuery = z.infer<typeof reportQuery>;
export type OrderStatusValue = (typeof ORDER_STATUSES)[number];
