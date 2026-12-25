import axios from "axios";
import { prisma } from "../../shared/prisma";
import { ApiError } from "../../helpers/ApiError";
import { revalidateFrontend } from "../../utils/revalidateFrontend";
import { integrationConfig } from "./integration.services";

// Facebook Graph API: Page-এর review (Recommendation)। Page access token + pages_read_user_content লাগে
const GRAPH = "https://graph.facebook.com/v24.0";
const FIELDS = "reviewer{id,name},review_text,recommendation_type,rating,created_time";
const KEY = "main";

type FbReview = {
    reviewer?: { id?: string; name?: string };
    review_text?: string;
    recommendation_type?: "positive" | "negative";
    rating?: number;
    created_time: string;
};

let running: Promise<{ added: number; total: number }> | null = null;

const fetchAll = async (pageId: string, token: string) => {
    const out: FbReview[] = [];
    let url: string | null = `${GRAPH}/${pageId}/ratings`;
    let params: Record<string, string> | undefined = { fields: FIELDS, limit: "100", access_token: token };
    // সর্বোচ্চ ১০ পাতা (১০০০ review)
    for (let i = 0; url && i < 10; i++) {
        const res: { data: { data?: FbReview[]; paging?: { next?: string } } } = await axios.get(url, { params, timeout: 15000 });
        out.push(...(res.data.data ?? []));
        url = res.data.paging?.next ?? null;
        params = undefined;
    }
    return out;
};

const reason = (error: unknown) => {
    if (axios.isAxiosError(error)) {
        const fb = (error.response?.data as { error?: { message?: string; code?: number } } | undefined)?.error;
        if (fb?.message) return `Facebook: ${fb.message}${fb.code ? ` (code ${fb.code})` : ""}`;
        return `Could not reach Facebook (${error.code ?? error.message})`;
    }
    return error instanceof Error ? error.message : String(error);
};

const doSync = async () => {
    const { facebook } = await integrationConfig();
    if (!facebook.pageId || !facebook.token) throw new ApiError(400, "Add the Facebook Page ID and Page access token in Admin → Integrations first");
    try {
        const rows = (await fetchAll(facebook.pageId, facebook.token)).filter((r) => r.review_text?.trim());
        let added = 0;
        for (const r of rows) {
            const fbKey = `${r.reviewer?.id ?? "anon"}:${r.created_time}`;
            const data = {
                reviewerName: r.reviewer?.name?.trim() || "Facebook user",
                rating: r.rating ?? null,
                recommendation: r.recommendation_type ?? null,
                text: r.review_text!.trim().slice(0, 2000),
                reviewedAt: new Date(r.created_time),
            };
            const before = await prisma.facebookReview.findUnique({ where: { fbKey }, select: { id: true } });
            // লুকানো (hidden) admin-এর সিদ্ধান্ত, তাই update-এ বদলাই না
            await prisma.facebookReview.upsert({ where: { fbKey }, create: { fbKey, ...data }, update: data });
            if (!before) added++;
        }
        await prisma.integrationSetting.update({ where: { key: KEY }, data: { fbReviewsSyncedAt: new Date(), fbReviewsError: null } });
        await revalidateFrontend(["facebook-reviews"]);
        return { added, total: rows.length };
    } catch (error) {
        const why = reason(error).slice(0, 300);
        await prisma.integrationSetting.update({ where: { key: KEY }, data: { fbReviewsError: why } }).catch(() => undefined);
        throw new ApiError(502, why);
    }
};

// একসাথে দুটো sync চলে না
const sync = () => {
    if (!running) running = doSync().finally(() => (running = null));
    return running;
};

const listPublic = async () => {
    const { facebook } = await integrationConfig();
    const rows = await prisma.facebookReview.findMany({
        where: { hidden: false, ...(facebook.positiveOnly && { NOT: { recommendation: "negative" } }) },
        orderBy: { reviewedAt: "desc" },
        take: 30,
        select: { id: true, reviewerName: true, rating: true, recommendation: true, text: true, reviewedAt: true },
    });
    return { pageUrl: facebook.pageId ? `https://www.facebook.com/${facebook.pageId}/reviews` : null, reviews: rows };
};

const listAdmin = async () => {
    const [rows, setting] = await Promise.all([
        prisma.facebookReview.findMany({ orderBy: { reviewedAt: "desc" }, take: 500 }),
        prisma.integrationSetting.findUnique({
            where: { key: KEY },
            select: { fbPageId: true, fbPageToken: true, fbReviewsSyncedAt: true, fbReviewsError: true, fbReviewsPositiveOnly: true },
        }),
    ]);
    return {
        configured: Boolean(setting?.fbPageId && setting?.fbPageToken),
        positiveOnly: setting?.fbReviewsPositiveOnly ?? true,
        syncedAt: setting?.fbReviewsSyncedAt ?? null,
        error: setting?.fbReviewsError ?? null,
        reviews: rows,
    };
};

const setHidden = async (id: string, hidden: boolean) => {
    const row = await prisma.facebookReview.update({ where: { id }, data: { hidden } }).catch(() => null);
    if (!row) throw new ApiError(404, "Review not found");
    await revalidateFrontend(["facebook-reviews"]);
    return row;
};

// Server চালু থাকলে প্রতি ৬ ঘণ্টায় নিজে থেকে নতুন review আনে (setting না থাকলে চুপচাপ বাদ)
export const startFacebookReviewSync = () => {
    const tick = () =>
        sync().catch((e) => {
            if (!(e instanceof ApiError && e.statusCode === 400)) console.error("[FB reviews]", e instanceof Error ? e.message : e);
        });
    setTimeout(tick, 60_000).unref();
    setInterval(tick, 6 * 60 * 60 * 1000).unref();
};

export const facebookReviewService = { sync, listPublic, listAdmin, setHidden };
