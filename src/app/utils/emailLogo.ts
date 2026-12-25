import fs from "fs/promises";
import path from "path";
import sharp from "sharp";
import { prisma } from "../shared/prisma";
import { UPLOAD_ROOT } from "../helpers/fileUploaders";
import { DEFAULT_EMAIL_LOGO } from "./emailLogo.default";

// সব email-এ BGP logo। Outlook ইত্যাদি webp/svg দেখায় না আর বাইরের ছবি আটকে রাখে,
// তাই logo PNG বানিয়ে email-এর ভিতরেই (cid) যায়।
const CID = "bgp-logo";
export const LOGO_SRC = `cid:${CID}`;

let cache: { key: string; png: Buffer } | null = null;

// Admin-এর header logo; না থাকলে বা file পড়া না গেলে BGP-র default logo
const logoPng = async () => {
    const key = (await prisma.siteSetting.findUnique({ where: { key: "main" }, select: { headerLogoPublicId: true } }).catch(() => null))?.headerLogoPublicId ?? "";
    if (cache?.key === key) return cache.png;
    let png = Buffer.from(DEFAULT_EMAIL_LOGO, "base64");
    if (key) {
        try {
            const input = await fs.readFile(path.join(UPLOAD_ROOT, key));
            png = await sharp(input).resize({ height: 120, withoutEnlargement: true }).png({ compressionLevel: 9 }).toBuffer();
        } catch (error) {
            console.warn("[Email] could not read the header logo, using the default:", error instanceof Error ? error.message : error);
        }
    }
    cache = { key, png };
    return png;
};

export const emailLogo = async () => ({ filename: "bgp-logo.png", content: await logoPng(), contentType: "image/png", cid: CID });
export const emailLogoDataUrl = async () => `data:image/png;base64,${(await logoPng()).toString("base64")}`;
export const emailLogoImg = (src: string) => `<img src="${src}" alt="bgp.com.bd" height="56" style="height:56px;width:auto;max-width:240px;border:0">`;
