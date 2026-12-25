import { Router } from "express";
import rateLimit from "express-rate-limit";
import { validateRequest } from "../../middlewares/validateRequest";
import { analyticsController } from "./analytics.controllers";
import { analyticsValidation } from "./analytics.validation";

const router = Router();

// Browser থেকে আসে; IP প্রতি সীমা যাতে গণনা ফোলানো না যায়
const eventLimiter = rateLimit({
    windowMs: 10 * 60 * 1000,
    limit: 120,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { success: false, message: "Too many events", data: null },
});

router.post("/events", eventLimiter, validateRequest(analyticsValidation.event), analyticsController.record);

export const analyticsRoutes = router;
