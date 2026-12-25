import { ApiError } from "../helpers/ApiError";

// বাইরের API (bKash, Nagad, courier) ডাকার জন্য: timeout আছে, আর ভুল হলে পরিষ্কার message
export const httpJson = async <T = Record<string, unknown>>(
    url: string,
    init: { method?: string; headers?: Record<string, string>; body?: unknown; timeoutMs?: number; label: string },
): Promise<{ status: number; ok: boolean; data: T }> => {
    let res: Response;
    try {
        res = await fetch(url, {
            method: init.method ?? (init.body === undefined ? "GET" : "POST"),
            headers: { Accept: "application/json", ...(init.body !== undefined && { "Content-Type": "application/json" }), ...init.headers },
            body: init.body === undefined ? undefined : JSON.stringify(init.body),
            signal: AbortSignal.timeout(init.timeoutMs ?? 30000),
        });
    } catch (error) {
        const timeout = error instanceof Error && error.name === "TimeoutError";
        throw new ApiError(502, `${init.label}: ${timeout ? "no response (timeout)" : "could not connect"}`);
    }
    const text = await res.text();
    let data: T;
    try {
        data = (text ? JSON.parse(text) : {}) as T;
    } catch {
        throw new ApiError(502, `${init.label}: unexpected response (HTTP ${res.status})`);
    }
    return { status: res.status, ok: res.ok, data };
};

// API-র error থেকে পড়ার মতো message
export const pickMessage = (data: unknown, fallback: string) => {
    if (data && typeof data === "object") {
        const d = data as Record<string, unknown>;
        for (const k of ["statusMessage", "errorMessage", "message", "msg", "error", "reason"]) {
            const v = d[k];
            if (typeof v === "string" && v.trim()) return v.trim().slice(0, 200);
            if (v && typeof v === "object" && !Array.isArray(v)) {
                const first = Object.values(v as Record<string, unknown>).flat()[0];
                if (typeof first === "string") return first.slice(0, 200);
            }
        }
        if (d.errors && typeof d.errors === "object") {
            const first = Object.values(d.errors as Record<string, unknown>).flat()[0];
            if (typeof first === "string") return first.slice(0, 200);
        }
    }
    return fallback;
};
