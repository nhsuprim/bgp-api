import axios from "axios";
import { env } from "../config/env";

let warned = false;

// create/update/delete-এর পরে await করে ডাকো। ব্যর্থ হলেও মূল কাজ আটকাবে না,
// তবে log-এ পরিষ্কার জানায়, যাতে "admin-এ বদলালাম কিন্তু site-এ আসে না" খুঁজতে না হয়।
export const revalidateFrontend = async (tags: string[]) => {
    if (!tags.length) return;
    if (!env.frontendUrl || !env.revalidateSecret) {
        if (!warned) {
            warned = true;
            console.warn(
                "⚠️  FRONTEND_URL বা REVALIDATE_SECRET .env-এ নেই, তাই admin-এর পরিবর্তন site-এ সাথে সাথে যাবে না (সর্বোচ্চ ১ মিনিট দেরি হবে)। দুই দিকে একই REVALIDATE_SECRET দাও।",
            );
        }
        return;
    }
    const [result] = await Promise.allSettled([
        axios.post(`${env.frontendUrl}/api/revalidate`, { tags }, { headers: { "x-revalidate-secret": env.revalidateSecret }, timeout: 5000 }),
    ]);
    if (result.status === "rejected") {
        const reason = axios.isAxiosError(result.reason) ? (result.reason.response?.status ?? result.reason.code) : result.reason;
        console.warn(`⚠️  Frontend revalidate ব্যর্থ (${String(reason)}): ${env.frontendUrl}/api/revalidate। FRONTEND_URL ও দুই দিকের REVALIDATE_SECRET মিলিয়ে দেখো।`);
    }
};
