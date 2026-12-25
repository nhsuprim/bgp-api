// Courier-এর নিজের status-কে আমাদের ৪ ভাগে ফেলা
export type Outcome = "delivered" | "partial" | "returned" | "active";

const norm = (s: string) =>
    s
        .trim()
        .toLowerCase()
        .replace(/^order\./, "")
        .replace(/[\s.-]+/g, "_");

// approval_pending = courier delivered বলেছে, শুধু তাদের ভিতরে অনুমোদন বাকি
const DELIVERED = new Set(["delivered", "delivery", "delivered_approval_pending", "successful", "completed"]);
const PARTIAL = new Set(["partial_delivered", "partial_delivery", "partial_delivered_approval_pending", "partially_delivered", "exchanged"]);
// Steadfast-এ "cancelled" মানে parcel customer নেয়নি, আমাদের কাছে ফেরত আসছে/এসেছে
const RETURNED = new Set([
    "returned",
    "return",
    "returned_to_merchant",
    "paid_return",
    "cancelled",
    "cancelled_approval_pending",
    "return_delivered",
    "returned_to_seller",
    "closed",
]);

export const classify = (status: string | null | undefined): Outcome => {
    if (!status) return "active";
    const s = norm(status);
    if (DELIVERED.has(s)) return "delivered";
    if (PARTIAL.has(s)) return "partial";
    if (RETURNED.has(s) || /^return(ed)?_to_merchant$/.test(s)) return "returned";
    return "active";
};

export const statusLabel = (status: string) => norm(status).replace(/_/g, " ");

// webhook-এর body থেকে সংখ্যা পড়া ("৳ 1,200" বা "1200.00" দুটোই)
export const num = (v: unknown): number | null => {
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (typeof v === "string") {
        const n = Number(v.replace(/[^\d.-]/g, ""));
        return v.trim() && Number.isFinite(n) ? n : null;
    }
    return null;
};
export const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : null);
