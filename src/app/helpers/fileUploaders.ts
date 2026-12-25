import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import multer from "multer";
import sharp from "sharp";
import { env } from "../config/env";
import { ApiError } from "./ApiError";

// ছবি project-এর ভিতরেই থাকে: <UPLOAD_DIR>/<folder>/<uuid>.webp, serve হয় /uploads/... থেকে
export const UPLOAD_ROOT = path.resolve(process.cwd(), env.uploads.dir);
export const UPLOAD_ROUTE = "/uploads";

const ALLOWED = ["image/png", "image/jpeg", "image/webp", "image/svg+xml", "image/x-icon", "image/vnd.microsoft.icon"];

// memory-তে রাখি, তারপর sharp দিয়ে optimize করে disk-এ লিখি
export const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 3 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
        if (ALLOWED.includes(file.mimetype)) return cb(null, true);
        cb(new ApiError(400, "Only PNG, JPG, WEBP, SVG or ICO images are allowed"));
    },
});

type UploadOptions = { folder: string; maxWidth?: number; format?: "webp" | "png" };

const isIcon = (file: Express.Multer.File) => file.mimetype.includes("icon");

// key = "<folder>/<file>"; root-এর বাইরে যাওয়া যাবে না
const resolveKey = (key: string) => {
    const full = path.resolve(UPLOAD_ROOT, key);
    if (!full.startsWith(UPLOAD_ROOT + path.sep)) throw new ApiError(400, "Invalid file path");
    return full;
};

const optimize = async (file: Express.Multer.File, maxWidth: number, format: "webp" | "png") => {
    try {
        // SVG-ও rasterize হয় (SVG-র ভিতরের script চালানোর সুযোগ থাকে না)
        const image = sharp(file.buffer, { density: 300 }).rotate().resize({ width: maxWidth, withoutEnlargement: true });
        return format === "png" ? await image.png({ compressionLevel: 9, palette: true }).toBuffer() : await image.webp({ quality: 82, effort: 5 }).toBuffer();
    } catch {
        throw new ApiError(400, "Could not read this image. Please upload a valid PNG, JPG, WEBP or SVG file");
    }
};

const uploadImage = async (file: Express.Multer.File, { folder, maxWidth = 1200, format = "webp" }: UploadOptions) => {
    // ICO sharp পড়তে পারে না, তাই যেমন আছে তেমন রাখি
    const ext = isIcon(file) ? "ico" : format;
    const buffer = isIcon(file) ? file.buffer : await optimize(file, maxWidth, format);

    const key = `${folder}/${crypto.randomUUID()}.${ext}`;
    const full = resolveKey(key);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, buffer);

    // Masonry gallery-র জন্য মাপও ফেরত দিই (ICO-র মাপ লাগে না)
    const meta = isIcon(file) ? null : await sharp(buffer).metadata().catch(() => null);

    // publicId = disk key, url = public link
    return { url: `${env.uploads.publicUrl}${UPLOAD_ROUTE}/${key}`, publicId: key, width: meta?.width ?? 0, height: meta?.height ?? 0 };
};

const deleteImage = async (publicId?: string | null) => {
    if (!publicId) return;
    await fs.rm(resolveKey(publicId), { force: true });
    await deleteJpegCopy(publicId);
};

// WebP ছবির JPG কপি (Meta catalog / Facebook share সব জায়গায় JPG নিশ্চিত চলে)।
// একবার বানিয়ে <UPLOAD_ROOT>/_jpg/-এ রেখে দিই, পরের বার সেখান থেকে।
const JPG_CACHE = "_jpg";
const jpegCopy = async (key: string) => {
    if (!/^[\w-]+\/[\w-]+\.(webp|png|jpe?g)$/i.test(key)) throw new ApiError(404, "Image not found");
    const source = resolveKey(key);
    const cached = resolveKey(`${JPG_CACHE}/${key.replace(/\.\w+$/, "")}.jpg`);
    const hit = await fs.readFile(cached).catch(() => null);
    if (hit) return hit;
    const input = await fs.readFile(source).catch(() => null);
    if (!input) throw new ApiError(404, "Image not found");
    const buffer = await sharp(input).flatten({ background: "#ffffff" }).jpeg({ quality: 85, mozjpeg: true }).toBuffer();
    await fs.mkdir(path.dirname(cached), { recursive: true });
    await fs.writeFile(cached, buffer);
    return buffer;
};

// নিজের upload-এর link হলে JPG route-এর link, না হলে যেমন আছে তেমন
export const jpgUrl = (url: string | null | undefined) => {
    if (!url) return null;
    const prefix = `${env.uploads.publicUrl}${UPLOAD_ROUTE}/`;
    return url.startsWith(prefix) && !url.endsWith(".jpg") ? `${env.uploads.publicUrl}/media/jpg/${url.slice(prefix.length)}` : url;
};

const deleteJpegCopy = async (publicId?: string | null) => {
    if (!publicId || publicId.startsWith(`${JPG_CACHE}/`)) return;
    await fs.rm(resolveKey(`${JPG_CACHE}/${publicId.replace(/\.\w+$/, "")}.jpg`), { force: true }).catch(() => undefined);
};

export const fileUploader = { uploadImage, deleteImage, jpegCopy };
