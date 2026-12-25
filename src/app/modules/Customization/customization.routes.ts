import { Router } from "express";
import multer from "multer";
import rateLimit from "express-rate-limit";
import { customizationController } from "./customization.controllers";
import { ApiError } from "../../helpers/ApiError";

const router = Router();

export const CUSTOMER_IMAGE_MAX = 5;

// Customer-এর ছবি: শুধু PNG/JPG/WEBP, প্রতিটা 5 MB, একবারে ৫টা
const customerUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024, files: CUSTOMER_IMAGE_MAX },
    fileFilter: (_req, file, cb) => {
        if (["image/png", "image/jpeg", "image/webp"].includes(file.mimetype)) return cb(null, true);
        cb(new ApiError(400, "Only PNG, JPG or WEBP images are allowed"));
    },
});

// Login ছাড়াও order করা যায়, তাই IP প্রতি সীমা
const uploadLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 30,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { success: false, message: "Too many uploads. Please try again later", data: null },
});

router.post("/images", uploadLimiter, customerUpload.array("images", CUSTOMER_IMAGE_MAX), customizationController.uploadImages);

export const customizationRoutes = router;
