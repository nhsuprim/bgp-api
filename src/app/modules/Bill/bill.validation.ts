import { z } from "zod";

const objectId = z.string().regex(/^[a-f\d]{24}$/i, "Invalid id");
const money = z.number().min(0).max(100_000_000);
const text = (max: number) =>
    z
        .string()
        .trim()
        .max(max)
        .default("");
const optionalText = (max: number) =>
    z
        .string()
        .trim()
        .max(max)
        .nullish()
        .transform((v) => v || null);

export const docType = z.enum(["BILL", "CHALLAN"]);

const field = z.object({ label: z.string().trim().min(1, "Field name is required").max(40), value: text(200) });

const charge = z.object({
    label: z.string().trim().min(1, "Charge name is required").max(40),
    type: z.enum(["PERCENT", "FIXED"]),
    value: z.number().min(0).max(100_000_000),
});

const line = z.object({
    productId: objectId.nullish().transform((v) => v ?? null),
    variantId: z.string().max(60).nullish().transform((v) => v ?? null),
    description: z.string().trim().min(1, "Write the item description").max(300),
    quantity: z.number().positive("Quantity must be more than 0").max(1_000_000),
    unit: optionalText(20),
    rate: money.nullish().transform((v) => v ?? null),
});

const body = z
    .object({
        type: docType,
        date: z.coerce.date(),
        customerName: z.string().trim().min(1, "Name is required").max(120),
        customerPhone: optionalText(30),
        address: text(300),
        fields: z.array(field).max(15).default([]),
        items: z.array(line).min(1, "Add at least one item").max(100),
        discount: money.default(0),
        charges: z.array(charge).max(6).default([]),
        advance: money.default(0),
        note: text(500),
        billId: objectId.nullish().transform((v) => v ?? null),
    })
    .superRefine((v, ctx) => {
        if (v.type === "BILL")
            v.items.forEach((l, i) => {
                if (l.rate === null) ctx.addIssue({ code: "custom", path: ["items", i, "rate"], message: "Rate is required on a bill" });
            });
        v.charges.forEach((c, i) => {
            if (c.type === "PERCENT" && c.value > 100) ctx.addIssue({ code: "custom", path: ["charges", i, "value"], message: "Percent cannot be more than 100" });
        });
    })
    // Challan-এ টাকার কোনো হিসাব থাকে না
    .transform((v) => (v.type === "CHALLAN" ? { ...v, items: v.items.map((l) => ({ ...l, rate: null })), discount: 0, charges: [], advance: 0 } : v));

const listQuery = z.object({
    type: docType.optional(),
    q: z.string().trim().max(60).optional(),
    page: z.coerce.number().int().min(1).max(1000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
});

const productQuery = z.object({ q: z.string().trim().min(1).max(60) });

// ---------- ছাপার নকশা ----------

const label = (fallback: string) => z.string().trim().max(40).default(fallback);

const docConfig = (d: Record<string, string>) =>
    z.object({
        labels: z
            .object({
                number: label(d.number),
                date: label("Date"),
                name: label("Name"),
                phone: label("Phone"),
                address: label("Address"),
                sl: label(d.sl),
                description: label("Description"),
                quantity: label("Quantity"),
                unit: label("Unit"),
                rate: label("Rate"),
                amount: label("Taka"),
                subtotal: label("Subtotal"),
                discount: label("Discount"),
                total: label("Total"),
                advance: label("Advance"),
                due: label("Due"),
                receivedBy: label("Received by"),
                signature: label("Signature"),
            })
            .prefault({}),
        showPhone: z.boolean().default(true),
        showUnit: z.boolean().default(false),
        showWatermark: z.boolean().default(true),
        // নতুন bill/challan খুললে এই ঘরগুলো আগে থেকেই থাকে (মান খালি)
        defaultFields: z.array(z.string().trim().min(1).max(40)).max(10).default([]),
        // এক click-এ বসানোর মতো VAT/Tax (শুধু bill)
        chargePresets: z.array(charge).max(6).default([]),
        footerNote: text(300),
    });

const settings = z.object({
    company: z
        .object({
            name: z.string().trim().max(60).default("BANGLADESH GIFT PORTAL"),
            address: text(200).default("88, West Dholaipar, Dhaka."),
            email: text(80).default("support@bgp.com.bd"),
            website: text(80).default("www.bgp.com.bd"),
            phones: z.array(z.string().trim().min(1).max(30)).max(3).default(["01970-811588", "01777-811588"]),
        })
        .prefault({}),
    bill: docConfig({ number: "BILL", sl: "Sl." }).prefault({ chargePresets: [{ label: "VAT", type: "PERCENT", value: 15 }] }),
    challan: docConfig({ number: "CHALLAN", sl: "Sl. No." }).prefault({}),
});

const idParam = z.object({ id: objectId });

export const billValidation = { body, listQuery, productQuery, settings, idParam };
export type BillInput = z.infer<typeof body>;
export type BillListQuery = z.infer<typeof listQuery>;
export type BillSettings = z.infer<typeof settings>;
