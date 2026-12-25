import { Prisma } from "@prisma/client";
import { prisma } from "../../shared/prisma";
import { ApiError } from "../../helpers/ApiError";
import { fileUploader } from "../../helpers/fileUploaders";
import { BillInput, BillListQuery, BillSettings, billValidation } from "./bill.validation";

const SETTINGS_KEY = "main";
const round2 = (n: number) => Math.round(n * 100) / 100;

// Subtotal, ছাড়, VAT/Tax, অগ্রিম থেকে মোট আর বাকি (সব server-এ)
export const computeTotals = (input: Pick<BillInput, "type" | "items" | "discount" | "charges" | "advance">) => {
    if (input.type === "CHALLAN") return { subtotal: 0, total: 0, due: 0, chargeAmounts: [] as number[] };
    const subtotal = round2(input.items.reduce((s, l) => s + (l.rate ?? 0) * l.quantity, 0));
    const discount = Math.min(input.discount, subtotal);
    const base = subtotal - discount;
    const chargeAmounts = input.charges.map((c) => round2(c.type === "PERCENT" ? (base * c.value) / 100 : c.value));
    const total = round2(base + chargeAmounts.reduce((s, n) => s + n, 0));
    const due = round2(Math.max(0, total - input.advance));
    return { subtotal, total, due, chargeAmounts };
};

// মাসভিত্তিক ক্রমিক নম্বর: B2612001 / C2612001 (বাংলাদেশ সময়)
const nextNumber = async (type: BillInput["type"]) => {
    const now = new Date(Date.now() + 6 * 3600 * 1000);
    const yymm = `${String(now.getUTCFullYear()).slice(2)}${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
    const prefix = type === "BILL" ? "B" : "C";
    const counter = await prisma.counter.upsert({ where: { key: `bill-${prefix}${yymm}` }, create: { key: `bill-${prefix}${yymm}`, value: 1 }, update: { value: { increment: 1 } } });
    return `${prefix}${yymm}${String(counter.value).padStart(3, "0")}`;
};

const toData = (input: BillInput) => {
    const { subtotal, total, due } = computeTotals(input);
    return {
        type: input.type,
        date: input.date,
        customerName: input.customerName,
        customerPhone: input.customerPhone,
        address: input.address,
        fields: input.fields,
        items: input.items,
        discount: input.type === "BILL" ? Math.min(input.discount, subtotal) : 0,
        charges: input.charges,
        advance: input.advance,
        subtotal,
        total,
        due,
        note: input.note,
        billId: input.billId,
    };
};

const getAll = async (query: BillListQuery) => {
    const q = query.q?.trim();
    const where: Prisma.BillWhereInput = {
        ...(query.type && { type: query.type }),
        ...(q && {
            OR: [
                { number: { contains: q, mode: "insensitive" } },
                { customerName: { contains: q, mode: "insensitive" } },
                { customerPhone: { contains: q } },
            ],
        }),
    };
    const [items, total] = await Promise.all([
        prisma.bill.findMany({ where, orderBy: { createdAt: "desc" }, skip: (query.page - 1) * query.limit, take: query.limit }),
        prisma.bill.count({ where }),
    ]);
    return { items, meta: { page: query.page, limit: query.limit, total, totalPages: Math.ceil(total / query.limit) } };
};

const getById = async (id: string) => {
    const bill = await prisma.bill.findUnique({ where: { id } });
    if (!bill) throw new ApiError(404, "Bill not found");
    const challans = bill.type === "BILL" ? await prisma.bill.findMany({ where: { billId: bill.id }, select: { id: true, number: true } }) : [];
    return { ...bill, challans };
};

const checkBillRef = async (input: BillInput) => {
    if (!input.billId) return;
    if (input.type !== "CHALLAN") throw new ApiError(400, "Only a challan can be linked to a bill");
    const n = await prisma.bill.count({ where: { id: input.billId, type: "BILL" } });
    if (!n) throw new ApiError(400, "The linked bill was not found");
};

const create = async (input: BillInput, userId?: string) => {
    await checkBillRef(input);
    return prisma.bill.create({ data: { ...toData(input), number: await nextNumber(input.type), createdById: userId ?? null } });
};

const update = async (id: string, input: BillInput) => {
    const old = await prisma.bill.findUnique({ where: { id }, select: { type: true } });
    if (!old) throw new ApiError(404, "Bill not found");
    if (old.type !== input.type) throw new ApiError(400, "A bill cannot be changed to a challan");
    await checkBillRef(input);
    return prisma.bill.update({ where: { id }, data: toData(input) });
};

const remove = async (id: string) => {
    const old = await prisma.bill.findUnique({ where: { id }, select: { id: true } });
    if (!old) throw new ApiError(404, "Bill not found");
    await prisma.bill.updateMany({ where: { billId: id }, data: { billId: null } });
    await prisma.bill.delete({ where: { id } });
    return null;
};

// Bill-এ বসানোর জন্য website-এর product খোঁজা: নাম বা SKU, প্রতিটা variant-এর বিক্রয়মূল্য সহ
const searchProducts = async (q: string) => {
    const products = await prisma.product.findMany({
        where: {
            status: { not: "ARCHIVED" },
            OR: [{ name: { contains: q, mode: "insensitive" } }, { sku: { contains: q, mode: "insensitive" } }, { variants: { some: { sku: { contains: q, mode: "insensitive" } } } }],
        },
        orderBy: { soldCount: "desc" },
        take: 10,
        select: { id: true, name: true, sku: true, unit: true, images: true, basePrice: true, discountPrice: true, options: true, variants: true },
    });
    return products.map((p) => ({
        id: p.id,
        name: p.name,
        sku: p.sku,
        unit: p.unit,
        image: p.images[0]?.url ?? null,
        price: p.discountPrice ?? p.basePrice,
        variants: p.options.length
            ? p.variants
                  .filter((v) => v.isActive)
                  .map((v) => ({ id: v.id, label: v.options.map((o) => o.value).join(" / "), sku: v.sku, price: v.discountPrice ?? v.basePrice }))
            : [],
    }));
};

const getSettings = async (): Promise<BillSettings & { logo: string | null; watermark: string | null }> => {
    const row = await prisma.billSetting.findUnique({ where: { key: SETTINGS_KEY } });
    // পুরনো/অসম্পূর্ণ config থাকলেও default দিয়ে পূরণ হয়
    const parsed = billValidation.settings.safeParse(row?.config ?? {});
    const config = parsed.success ? parsed.data : billValidation.settings.parse({});
    return { ...config, logo: row?.logo ?? null, watermark: row?.watermark ?? null };
};

// ছাপার ছবি: logo (উপরে) আর watermark (মাঝের হালকা বাঁকা ছাপ)
export type BillImageField = "logo" | "watermark";
const IMAGE = { logo: { publicId: "logoPublicId", width: 900 }, watermark: { publicId: "watermarkPublicId", width: 1400 } } as const;

const ensureRow = async () => {
    const row = await prisma.billSetting.findUnique({ where: { key: SETTINGS_KEY } });
    if (row) return row;
    const config = billValidation.settings.parse({}) as unknown as Prisma.InputJsonValue;
    return prisma.billSetting.create({ data: { key: SETTINGS_KEY, config } });
};

const setImage = async (field: BillImageField, file: Express.Multer.File) => {
    const row = await ensureRow();
    const { publicId, width } = IMAGE[field];
    // PNG রাখি: স্বচ্ছ অংশ থাকে, print-এ সব জায়গায় চলে
    const uploaded = await fileUploader.uploadImage(file, { folder: "bills", maxWidth: width, format: "png" });
    await prisma.billSetting.update({ where: { key: SETTINGS_KEY }, data: { [field]: uploaded.url, [publicId]: uploaded.publicId } });
    await fileUploader.deleteImage(row[publicId]).catch(() => undefined);
    return getSettings();
};

const removeImage = async (field: BillImageField) => {
    const row = await ensureRow();
    const { publicId } = IMAGE[field];
    await prisma.billSetting.update({ where: { key: SETTINGS_KEY }, data: { [field]: null, [publicId]: null } });
    await fileUploader.deleteImage(row[publicId]).catch(() => undefined);
    return getSettings();
};

const updateSettings = async (input: BillSettings) => {
    const config = input as unknown as Prisma.InputJsonValue;
    await prisma.billSetting.upsert({ where: { key: SETTINGS_KEY }, create: { key: SETTINGS_KEY, config }, update: { config } });
    return getSettings();
};

export const billService = { getAll, getById, create, update, remove, searchProducts, getSettings, updateSettings, setImage, removeImage };
