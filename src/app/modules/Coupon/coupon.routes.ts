import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { authenticate } from "../../middlewares/authenticate";
import { authorize } from "../../middlewares/authorize";
import { validateRequest } from "../../middlewares/validateRequest";
import { couponController } from "./coupon.controllers";
import { couponValidation } from "./coupon.validation";

const router = Router();

// কোড অনুমান করে খোঁজা ঠেকাতে IP প্রতি সীমা
const applyLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { success: false, message: "Too many tries. Please wait a few minutes", data: null },
});

router.post("/apply", applyLimiter, validateRequest(couponValidation.apply), couponController.apply);

router.get("/admin", authenticate, authorize("COUPON_MANAGE"), couponController.getAll);
router.post("/admin", authenticate, authorize("COUPON_MANAGE"), validateRequest(couponValidation.body), couponController.create);
router.get("/admin/:id", authenticate, authorize("COUPON_MANAGE"), couponController.getById);
router.put("/admin/:id", authenticate, authorize("COUPON_MANAGE"), validateRequest(couponValidation.body), couponController.update);
router.patch("/admin/:id/active", authenticate, authorize("COUPON_MANAGE"), validateRequest(z.object({ isActive: z.boolean() })), couponController.setActive);
router.delete("/admin/:id", authenticate, authorize("COUPON_MANAGE"), couponController.remove);

export const couponRoutes = router;
