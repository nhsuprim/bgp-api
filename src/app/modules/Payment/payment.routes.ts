import { NextFunction, Request, Response, Router } from "express";
import rateLimit from "express-rate-limit";
import { authenticate } from "../../middlewares/authenticate";
import { authorize } from "../../middlewares/authorize";
import { confirmPassword, confirmPasswordLimiter, freshAdmin } from "../../middlewares/sensitive";
import { validateRequest } from "../../middlewares/validateRequest";
import { paymentController } from "./payment.controllers";
import { paymentValidation } from "./payment.validation";

const router = Router();

const limit = (max: number) =>
    rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: max,
        standardHeaders: "draft-8",
        legacyHeaders: false,
        message: { success: false, message: "Too many tries. Please wait a few minutes", data: null },
    });

// callback-এ কোনো error হলেও customer যেন সাদা পাতায় আটকে না থাকে
const safe = (fn: (req: Request, res: Response) => Promise<void>) => async (req: Request, res: Response, next: NextFunction) => {
    try {
        await fn(req, res);
    } catch (error) {
        next(error);
    }
};

router.post("/start", limit(20), validateRequest(paymentValidation.start), paymentController.start);
router.get("/bkash/callback", limit(60), safe(paymentController.bkashCallback));
router.get("/nagad/callback", limit(60), safe(paymentController.nagadCallback));

// Key-এর page: JWT + database-এ আবার admin যাচাই; save/refund-এ password আবার লাগে
const keys = [authenticate, authorize("INTEGRATION_MANAGE"), freshAdmin];
router.get("/admin/settings", ...keys, paymentController.getSettings);
router.put("/admin/settings", ...keys, confirmPasswordLimiter, confirmPassword, validateRequest(paymentValidation.settings), paymentController.updateSettings);
router.post("/admin/test/bkash", ...keys, limit(20), paymentController.testBkash);
router.post("/admin/orders/:id/check", authenticate, authorize("ORDER_MANAGE"), limit(60), paymentController.recheck);
router.post(
    "/admin/orders/:id/refund",
    authenticate,
    authorize("ORDER_MANAGE"),
    freshAdmin,
    confirmPasswordLimiter,
    confirmPassword,
    validateRequest(paymentValidation.refund),
    paymentController.refund,
);

export const paymentRoutes = router;
