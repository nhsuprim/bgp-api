import crypto from "crypto";
import { ApiError } from "../../helpers/ApiError";
import { httpJson, pickMessage } from "../../utils/httpJson";
import { courierCredentials } from "./courier.settings";
import { ApiProvider } from "./courier.validation";
import { num, str } from "./courier.status";

// প্রতিটা courier-এর API একই আকারে: create (parcel বানানো) আর status (এখন কোথায়)

export type Parcel = {
    invoice: string;
    name: string;
    phone: string;
    address: string;
    district: string;
    codAmount: number;
    value: number;
    itemCount: number;
    description: string;
    note: string;
    weight?: number;
    redxArea?: { id: number; name: string };
};

export type Created = { consignmentId: string; trackingCode: string | null; trackingUrl: string | null; status: string | null; deliveryFee: number | null };
// status ছাড়া বাকিগুলো courier দিলে তবেই আসে
export type Tracked = {
    status: string;
    message?: string | null;
    deliveryFee?: number | null;
    collectedAmount?: number | null;
    // courier আমাদের টাকা দিয়ে দিয়েছে (invoice/payment id সহ)
    payoutRef?: string | null;
};
// Courier-এর payment (settlement): কোন consignment-এর কত টাকা কবে দিল
export type Payout = { ref: string; paidAt: Date | null; items: { consignmentId: string; amount: number | null; deliveryFee: number | null }[] };

type Creds = Awaited<ReturnType<typeof courierCredentials>>;

const fail = (name: string, data: unknown, fallback = "request failed"): never => {
    throw new ApiError(502, `${name}: ${pickMessage(data, fallback)}`);
};

// ---------- Steadfast ----------
const steadfast = {
    create: async (c: Creds, p: Parcel): Promise<Created> => {
        const s = c.STEADFAST();
        const { data } = await httpJson<{ status?: number; consignment?: Record<string, string | number> }>(`${s.baseUrl}/create_order`, {
            label: "Steadfast",
            headers: { "Api-Key": s.apiKey, "Secret-Key": s.secretKey },
            body: {
                invoice: p.invoice,
                recipient_name: p.name,
                recipient_phone: p.phone,
                recipient_address: p.address,
                cod_amount: p.codAmount,
                note: p.note || undefined,
                item_description: p.description,
            },
        });
        const con = data.consignment;
        if (data.status !== 200 || !con?.consignment_id) return fail("Steadfast", data);
        const code = con.tracking_code ? String(con.tracking_code) : null;
        return {
            consignmentId: String(con.consignment_id),
            trackingCode: code,
            trackingUrl: code ? `https://steadfast.com.bd/t/${code}` : null,
            status: con.status ? String(con.status) : null,
            deliveryFee: null,
        };
    },
    status: async (c: Creds, id: string): Promise<Tracked> => {
        const s = c.STEADFAST();
        const { data } = await httpJson<{ status?: number; delivery_status?: string }>(`${s.baseUrl}/status_by_cid/${encodeURIComponent(id)}`, {
            label: "Steadfast",
            headers: { "Api-Key": s.apiKey, "Secret-Key": s.secretKey },
        });
        if (!data.delivery_status) return fail("Steadfast", data, "status not found");
        return { status: data.delivery_status };
    },
    // Steadfast-এর payment তালিকা, প্রতিটার ভিতরের consignment সহ (নতুন কয়েকটা)
    payouts: async (c: Creds, max = 5): Promise<Payout[]> => {
        const s = c.STEADFAST();
        const headers = { "Api-Key": s.apiKey, "Secret-Key": s.secretKey };
        const { data } = await httpJson<unknown>(`${s.baseUrl}/payments`, { label: "Steadfast", headers });
        const root = data as Record<string, unknown>;
        const list = (Array.isArray(root?.data) ? root.data : Array.isArray(data) ? data : []) as Record<string, unknown>[];
        const out: Payout[] = [];
        for (const p of list.slice(0, max)) {
            const ref = str(p.id ?? p.payment_id);
            if (!ref) continue;
            const { data: detail } = await httpJson<unknown>(`${s.baseUrl}/payments/${encodeURIComponent(ref)}`, { label: "Steadfast", headers });
            const d = detail as Record<string, unknown>;
            const rows = (Array.isArray(d?.data) ? d.data : Array.isArray(d?.consignments) ? d.consignments : []) as Record<string, unknown>[];
            const when = str(p.created_at ?? p.updated_at ?? p.date);
            out.push({
                ref,
                paidAt: when && !Number.isNaN(Date.parse(when)) ? new Date(when) : null,
                items: rows
                    .map((r) => ({ consignmentId: str(r.consignment_id ?? r.cid) ?? "", amount: num(r.cod_amount ?? r.amount), deliveryFee: num(r.delivery_charge ?? r.charge) }))
                    .filter((r) => r.consignmentId),
            });
        }
        return out;
    },
};

// ---------- Pathao (OAuth token, memory-তে রাখা) ----------
const pathaoTokens = new Map<string, { token: string; expiresAt: number }>();
const pathaoToken = async (c: Creds) => {
    const s = c.PATHAO();
    const key = crypto.createHash("sha256").update(`${s.baseUrl}|${s.clientId}|${s.username}`).digest("hex");
    const cached = pathaoTokens.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.token;
    const { data } = await httpJson<{ access_token?: string; expires_in?: number }>(`${s.baseUrl}/aladdin/api/v1/issue-token`, {
        label: "Pathao",
        body: { client_id: s.clientId, client_secret: s.clientSecret, username: s.username, password: s.password, grant_type: "password" },
    });
    if (!data.access_token) return fail("Pathao", data, "could not log in. Check the Pathao credentials");
    pathaoTokens.set(key, { token: data.access_token, expiresAt: Date.now() + Math.max(60, (data.expires_in ?? 3600) - 300) * 1000 });
    return data.access_token;
};
const pathao = {
    create: async (c: Creds, p: Parcel): Promise<Created> => {
        const s = c.PATHAO();
        const { data } = await httpJson<{ code?: number; data?: Record<string, string | number> }>(`${s.baseUrl}/aladdin/api/v1/orders`, {
            label: "Pathao",
            headers: { Authorization: `Bearer ${await pathaoToken(c)}` },
            body: {
                store_id: s.storeId,
                merchant_order_id: p.invoice,
                recipient_name: p.name,
                recipient_phone: p.phone,
                recipient_address: p.address,
                delivery_type: 48,
                item_type: 2,
                special_instruction: p.note || undefined,
                item_quantity: p.itemCount,
                item_weight: p.weight ?? s.itemWeight,
                item_description: p.description,
                amount_to_collect: Math.round(p.codAmount),
            },
        });
        const d = data.data;
        if (!d?.consignment_id) return fail("Pathao", data);
        const id = String(d.consignment_id);
        return {
            consignmentId: id,
            trackingCode: id,
            trackingUrl: `https://merchant.pathao.com/tracking?consignment_id=${id}&phone=${p.phone}`,
            status: d.order_status ? String(d.order_status) : null,
            deliveryFee: Number(d.delivery_fee) || null,
        };
    },
    status: async (c: Creds, id: string): Promise<Tracked> => {
        const s = c.PATHAO();
        const { data } = await httpJson<{ data?: Record<string, unknown> }>(`${s.baseUrl}/aladdin/api/v1/orders/${encodeURIComponent(id)}/info`, {
            label: "Pathao",
            headers: { Authorization: `Bearer ${await pathaoToken(c)}` },
        });
        const d = data.data ?? {};
        const st = str(d.order_status_slug) || str(d.order_status);
        if (!st) return fail("Pathao", data, "status not found");
        // invoice_id আসা মানে Pathao এই parcel-এর টাকা আমাদের দিয়ে দিয়েছে
        return { status: st, deliveryFee: num(d.delivery_fee), collectedAmount: num(d.collected_amount), payoutRef: str(d.invoice_id) };
    },
};

// ---------- RedX ----------
const redx = {
    create: async (c: Creds, p: Parcel): Promise<Created> => {
        const s = c.REDX();
        if (!p.redxArea) throw new ApiError(400, "Choose the delivery area for RedX");
        const { data } = await httpJson<{ tracking_id?: string }>(`${s.baseUrl}/parcel`, {
            label: "RedX",
            headers: { "API-ACCESS-TOKEN": `Bearer ${s.token}` },
            body: {
                customer_name: p.name,
                customer_phone: p.phone,
                delivery_area: p.redxArea.name,
                delivery_area_id: p.redxArea.id,
                customer_address: p.address,
                merchant_invoice_id: p.invoice,
                cash_collection_amount: String(Math.round(p.codAmount)),
                parcel_weight: String(Math.round((p.weight ?? 0.5) * 1000)),
                instruction: p.note || "",
                value: String(Math.round(p.value)),
            },
        });
        if (!data.tracking_id) return fail("RedX", data);
        return {
            consignmentId: data.tracking_id,
            trackingCode: data.tracking_id,
            trackingUrl: `https://redx.com.bd/track-parcel/?trackingId=${data.tracking_id}`,
            status: "pending",
            deliveryFee: null,
        };
    },
    status: async (c: Creds, id: string): Promise<Tracked> => {
        const s = c.REDX();
        const { data } = await httpJson<{ parcel?: Record<string, unknown> }>(`${s.baseUrl}/parcel/info/${encodeURIComponent(id)}`, {
            label: "RedX",
            headers: { "API-ACCESS-TOKEN": `Bearer ${s.token}` },
        });
        const p = data.parcel ?? {};
        const st = str(p.status);
        if (!st) return fail("RedX", data, "status not found");
        return { status: st, deliveryFee: num(p.charge ?? p.delivery_charge), collectedAmount: num(p.collected_amount ?? p.cash_collected) };
    },
    areas: async (district: string) => {
        const c = await courierCredentials("REDX");
        const s = c.REDX();
        const { data } = await httpJson<{ areas?: { id: number; name: string; post_code?: number; division_name?: string }[] }>(
            `${s.baseUrl}/areas?${new URLSearchParams({ district_name: district })}`,
            {
                label: "RedX",
                headers: { "API-ACCESS-TOKEN": `Bearer ${s.token}` },
            },
        );
        if (!Array.isArray(data.areas)) return fail("RedX", data, "could not load areas");
        return data.areas.map((a) => ({ id: a.id, name: a.name }));
    },
};

// ---------- Paperfly ----------
const paperfly = {
    headers: (c: Creds) => {
        const s = c.PAPERFLY();
        return { Authorization: `Basic ${Buffer.from(`${s.username}:${s.password}`).toString("base64")}`, paperflykey: s.apiKey };
    },
    create: async (c: Creds, p: Parcel): Promise<Created> => {
        const s = c.PAPERFLY();
        const { data } = await httpJson<{ response_code?: number; success?: { tracking_number?: string } }>(`${s.baseUrl}/merchant/api/service/new_order_v2.php`, {
            label: "Paperfly",
            headers: paperfly.headers(c),
            body: {
                merchantOrderReference: p.invoice,
                storeName: s.storeName,
                productBrief: p.description.slice(0, 100),
                packagePrice: String(Math.round(p.codAmount)),
                max_weight: String(p.weight ?? 0.5),
                customerName: p.name,
                customerAddress: p.address,
                customerPhone: p.phone,
            },
        });
        const code = data.success?.tracking_number;
        if (!code) return fail("Paperfly", data);
        return { consignmentId: code, trackingCode: code, trackingUrl: null, status: "pending", deliveryFee: null };
    },
    status: async (c: Creds, id: string): Promise<Tracked> => {
        const s = c.PAPERFLY();
        const { data } = await httpJson<{ success?: { trackingStatus?: Record<string, string | null>[] } }>(`${s.baseUrl}/API-Order-Tracking`, {
            label: "Paperfly",
            headers: paperfly.headers(c),
            body: { ReferenceNumber: id },
        });
        const t = data.success?.trackingStatus?.[0];
        if (!t) return fail("Paperfly", data, "status not found");
        const steps: [string, string][] = [
            ["close", "closed"],
            ["Returned", "returned"],
            ["Delivered", "delivered"],
            ["Partial", "partial_delivered"],
            ["PickedForDelivery", "out_for_delivery"],
            ["ReceivedAtPoint", "at_hub"],
            ["inTransit", "in_transit"],
            ["Pick", "picked"],
        ];
        const hit = steps.find(([k]) => t[k] && t[k] !== "0" && t[k] !== "");
        return { status: hit ? hit[1] : "pending" };
    },
};

// ---------- Carrybee ----------
const carrybee = {
    headers: (c: Creds) => {
        const s = c.CARRYBEE();
        return { "Client-ID": s.clientId, "Client-Secret": s.clientSecret, "Client-Context": s.clientContext };
    },
    create: async (c: Creds, p: Parcel): Promise<Created> => {
        const s = c.CARRYBEE();
        const { data } = await httpJson<{ error?: boolean; data?: { order?: Record<string, string | number> } }>(`${s.baseUrl}/api/v2/orders`, {
            label: "Carrybee",
            headers: carrybee.headers(c),
            body: {
                store_id: s.storeId,
                merchant_order_id: p.invoice,
                delivery_type: 1,
                product_type: 1,
                recipient_phone: p.phone,
                recipient_name: p.name,
                recipient_address: p.address,
                special_instruction: p.note || undefined,
                product_description: p.description,
                item_weight: Math.round((p.weight ?? 0.5) * 1000),
                item_quantity: p.itemCount,
                collectable_amount: Math.round(p.codAmount),
            },
        });
        const o = data.data?.order;
        if (!o?.consignment_id) return fail("Carrybee", data);
        const id = String(o.consignment_id);
        return { consignmentId: id, trackingCode: id, trackingUrl: null, status: "pending", deliveryFee: Number(o.delivery_fee) || null };
    },
    status: async (c: Creds, id: string): Promise<Tracked> => {
        const s = c.CARRYBEE();
        const { data } = await httpJson<{ data?: Record<string, unknown> }>(`${s.baseUrl}/api/v2/orders/${encodeURIComponent(id)}/details`, {
            label: "Carrybee",
            headers: carrybee.headers(c),
        });
        const d = data.data ?? {};
        const st = str(d.transfer_status) || str(d.status);
        if (!st) return fail("Carrybee", data, "status not found");
        return { status: st, deliveryFee: num(d.delivery_fee), collectedAmount: num(d.collected_amount) };
    },
};

const map = { STEADFAST: steadfast, PATHAO: pathao, REDX: redx, PAPERFLY: paperfly, CARRYBEE: carrybee } as const;

export const courierApi = {
    create: async (provider: ApiProvider, parcel: Parcel) => map[provider].create(await courierCredentials(provider), parcel),
    status: async (provider: ApiProvider, consignmentId: string) => map[provider].status(await courierCredentials(provider), consignmentId),
    redxAreas: redx.areas,
    steadfastPayouts: async () => steadfast.payouts(await courierCredentials("STEADFAST")),
};
