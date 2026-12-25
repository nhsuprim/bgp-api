import axios from "axios";
import { integrationConfig } from "../modules/Integration/integration.services";
import { ApiError } from "../helpers/ApiError";
import type { SmsProvider } from "./smsProviders";

type SmsConfig = { provider: SmsProvider; urlTemplate: string; apiKey: string; senderId: string };

// 01XXXXXXXXX → 8801XXXXXXXXX (BD gateway গুলো এই format চায়)
const toIntl = (phone: string) => (phone.startsWith("0") ? `88${phone}` : phone);
const form = (data: Record<string, string>) => new URLSearchParams(data).toString();
const formHeaders = { "Content-Type": "application/x-www-form-urlencoded" };
const TIMEOUT = 15000;

// BulkSMSBD-র error code (docs অনুযায়ী)
const BULKSMSBD_ERRORS: Record<string, string> = {
    "1001": "Invalid number",
    "1002": "Sender ID is not correct or disabled",
    "1003": "Please fill all required fields or contact your system administrator",
    "1005": "Internal error",
    "1006": "Balance validity not available",
    "1007": "Balance insufficient",
    "1011": "User ID not found",
    "1012": "Masking SMS must be sent in Bengali",
    "1013": "Sender ID has not found gateway by API key",
    "1014": "Sender type name not found using this sender by API key",
    "1015": "Sender ID has not found any valid gateway by API key",
    "1016": "Sender type name active price info not found by this sender ID",
    "1017": "Sender type name price info not found by this sender ID",
    "1018": "The owner of this account is disabled",
    "1019": "The sender type name price of this account is disabled",
    "1020": "The parent of this account is not found",
    "1021": "The parent active sender type name price of this account is not found",
    "1031": "Your account is not verified, please contact the administrator",
    "1032": "IP not whitelisted",
};

type Result = { ok: true; info?: string } | { ok: false; reason: string };

// BulkSMSBD-র উত্তর থেকে পরিষ্কার কারণ। IP whitelist-এর বার্তায় IP বের করে বলে দিই কোথায় বসাতে হবে
const bulkReason = (data: { response_code?: unknown; error_message?: string; success_message?: string } | null) => {
    const code = String(data?.response_code ?? "");
    const raw = String(data?.error_message || data?.success_message || BULKSMSBD_ERRORS[code] || `Error code ${code || "unknown"}`);
    if (code === "1032" || /whitelist/i.test(raw)) {
        const ip = raw.match(/\d{1,3}(?:\.\d{1,3}){3}/)?.[0];
        return `BulkSMSBD blocked this server's IP${ip ? ` (${ip})` : ""}. Add ${ip ?? "the server IP"} to the IP whitelist in your BulkSMSBD panel (or turn IP whitelist off there), then try again. Gateway said: "${raw}"`;
    }
    return raw;
};

const providers: Record<Exclude<SmsProvider, "console">, { send: (c: SmsConfig, to: string, msg: string) => Promise<Result>; balance?: (c: SmsConfig) => Promise<string> }> = {
    // https://bulksmsbd.net — POST /api/smsapi, সফল হলে response_code 202
    bulksmsbd: {
        send: async (c, to, msg) => {
            const { data } = await axios.post(
                "https://bulksmsbd.net/api/smsapi",
                form({ api_key: c.apiKey, type: "text", number: toIntl(to), senderid: c.senderId, message: msg }),
                { headers: formHeaders, timeout: TIMEOUT },
            );
            const code = String(data?.response_code ?? "");
            if (code === "202") return { ok: true, info: data?.success_message };
            return { ok: false, reason: bulkReason(data) };
        },
        balance: async (c) => {
            const { data } = await axios.post("https://bulksmsbd.net/api/getBalanceApi", form({ api_key: c.apiKey }), { headers: formHeaders, timeout: TIMEOUT });
            if (data?.balance === undefined) throw new Error(bulkReason(data));
            return `৳ ${data.balance}`;
        },
    },
    // Alpha SMS (sms.net.bd) — POST https://api.sms.net.bd/sendsms, সফল হলে error 0
    alphasms: {
        send: async (c, to, msg) => {
            const { data } = await axios.post("https://api.sms.net.bd/sendsms", form({ api_key: c.apiKey, msg, to: toIntl(to), ...(c.senderId && { sender_id: c.senderId }) }), {
                headers: formHeaders,
                timeout: TIMEOUT,
            });
            if (Number(data?.error) === 0) return { ok: true, info: data?.msg };
            return { ok: false, reason: data?.msg || `Error ${data?.error ?? "unknown"}` };
        },
        balance: async (c) => {
            const { data } = await axios.get("https://api.sms.net.bd/user/balance/", { params: { api_key: c.apiKey }, timeout: TIMEOUT });
            if (Number(data?.error) !== 0) throw new Error(data?.msg || "Could not read balance");
            return `৳ ${data?.data?.balance}`;
        },
    },
    // যেকোনো gateway: admin-এর দেওয়া URL-এ GET
    http: {
        send: async (c, to, msg) => {
            if (!c.urlTemplate) return { ok: false, reason: "SMS gateway URL is not set" };
            const url = c.urlTemplate
                .replace("{key}", encodeURIComponent(c.apiKey))
                .replace("{sender}", encodeURIComponent(c.senderId))
                .replace("{to}", encodeURIComponent(toIntl(to)))
                .replace("{message}", encodeURIComponent(msg));
            const res = await axios.get(url, { timeout: TIMEOUT, validateStatus: () => true, responseType: "text" });
            if (res.status >= 200 && res.status < 300) return { ok: true, info: String(res.data).slice(0, 160) };
            return { ok: false, reason: `HTTP ${res.status}: ${String(res.data).slice(0, 160)}` };
        },
    },
};

// Gateway-তে যাওয়ার আগেই: key/Sender ID না থাকলে পরিষ্কার কারণ
const missing = (sms: SmsConfig): string | null => {
    if (sms.provider === "http") return sms.urlTemplate ? null : "Gateway URL is missing. Add it in Admin → Integrations → SMS and Save";
    if (!sms.apiKey) return "API key is missing. Add it in Admin → Integrations → SMS and Save";
    if (sms.provider === "bulksmsbd" && !sms.senderId) return "Sender ID is missing. Add it in Admin → Integrations → SMS and Save";
    return null;
};

// Gateway-তে পাঠানো; ব্যর্থ হলে কারণসহ Error
const deliver = async (to: string, message: string) => {
    const sms = (await integrationConfig()).sms;
    if (sms.provider === "console") {
        console.log(`[SMS:console] to=${to} message=${message}`);
        return "SMS is off: message written to the server log";
    }
    const why = missing(sms);
    if (why) throw new Error(why);
    let result: Result;
    try {
        result = await providers[sms.provider].send(sms, to, message);
    } catch (error) {
        result = { ok: false, reason: axios.isAxiosError(error) ? `Could not reach the SMS gateway (${error.code ?? error.message})` : String(error) };
    }
    if (!result.ok) throw new Error(result.reason);
    return result.info ?? "Sent";
};

// OTP ইত্যাদি: customer-কে সাধারণ message, কারণ server log-এ
const send = async (to: string, message: string) => {
    try {
        await deliver(to, message);
    } catch (error) {
        console.error(`[SMS] failed to=${to}:`, error instanceof Error ? error.message : error);
        throw new ApiError(502, "Could not send SMS. Please try again");
    }
};

// Admin-এর test: gateway-এর আসল উত্তর দেখায়
const sendTest = async (to: string, message: string) => {
    try {
        return await deliver(to, message);
    } catch (error) {
        throw new ApiError(502, `SMS failed: ${error instanceof Error ? error.message.slice(0, 400) : "unknown error"}`);
    }
};

// অটো SMS (order ইত্যাদি): ব্যর্থ হলে শুধু log, কাউকে আটকায় না
const notify = async (to: string, message: string) => {
    try {
        await deliver(to, message);
        return true;
    } catch (error) {
        console.error(`[SMS] notify failed to=${to}:`, error instanceof Error ? error.message : error);
        return false;
    }
};

const balance = async () => {
    const sms = (await integrationConfig()).sms;
    if (sms.provider === "console") throw new ApiError(400, "SMS is off. Choose a gateway in Admin → Integrations → SMS and Save first");
    const p = providers[sms.provider];
    if (!p.balance) throw new ApiError(400, "This gateway does not support balance check. Check it on the gateway's website");
    const why = missing(sms);
    if (why) throw new ApiError(400, why);
    try {
        return await p.balance(sms);
    } catch (error) {
        throw new ApiError(502, `Balance check failed: ${error instanceof Error ? error.message.slice(0, 400) : "unknown error"}`);
    }
};

export const smsSender = { send, sendTest, notify, balance };
