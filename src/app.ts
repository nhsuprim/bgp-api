import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";
import { env } from "./app/config/env";
import { UPLOAD_ROOT, UPLOAD_ROUTE, fileUploader } from "./app/helpers/fileUploaders";
import router from "./app/routes";
import { globalErrorHandle, notFound } from "./app/middlewares/globalErrorHandle";

const app = express();

app.set("trust proxy", 1);
app.disable("x-powered-by");

app.use(helmet());
app.use(
    cors({
        origin: (origin, callback) => {
            // server-to-server (origin নেই) ও allowlist-এর origin চলবে
            if (!origin || env.corsOrigins.includes(origin)) return callback(null, true);
            callback(new Error("Not allowed by CORS"));
        },
        credentials: true,
    }),
);
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use("/api", rateLimit({ windowMs: 15 * 60 * 1000, limit: 600, standardHeaders: "draft-8", legacyHeaders: false }));

// Upload করা ছবি (নাম uuid, তাই লম্বা cache)। Frontend অন্য domain থেকে দেখায় বলে cross-origin।
app.use(
    UPLOAD_ROUTE,
    express.static(UPLOAD_ROOT, {
        index: false,
        dotfiles: "deny",
        maxAge: "365d",
        immutable: true,
        setHeaders: (res) => {
            res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
            res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
        },
    }),
);

// WebP ছবির JPG কপি: Meta catalog feed ও og:image-এর জন্য (/api-এর বাইরে, তাই Facebook crawler rate limit-এ আটকায় না)
app.get("/media/jpg/:folder/:file", async (req, res, next) => {
    try {
        const buffer = await fileUploader.jpegCopy(`${req.params.folder}/${req.params.file}`);
        res.setHeader("Content-Type", "image/jpeg");
        res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
        res.send(buffer);
    } catch (error) {
        next(error);
    }
});

app.get("/", (_req, res) => {
    res.status(200).json({ success: true, message: "bgp.com.bd API is running", data: null });
});

app.use("/api/v1", router);

app.use(notFound);
app.use(globalErrorHandle);

export default app;
