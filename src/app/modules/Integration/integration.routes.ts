import { Router } from "express";
import rateLimit from "express-rate-limit";
import { authenticate } from "../../middlewares/authenticate";
import { authorize } from "../../middlewares/authorize";
import { validateRequest } from "../../middlewares/validateRequest";
import { confirmPassword, confirmPasswordLimiter, freshAdmin } from "../../middlewares/sensitive";
import { integrationController } from "./integration.controllers";
import { integrationValidation } from "./integration.validation";

const router = Router();
const admin = [authenticate, authorize("INTEGRATION_MANAGE"), freshAdmin];
const testLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { success: false, message: "Too many tests. Please wait", data: null },
});

// Browser-এ লাগে: Google login, Analytics, Pixel ID (secret না)
router.get("/public", integrationController.getPublic);
router.get("/facebook-reviews", integrationController.fbReviewsPublic);

router.get("/admin", ...admin, integrationController.getForAdmin);
router.put("/admin", ...admin, confirmPasswordLimiter, confirmPassword, validateRequest(integrationValidation.settings), integrationController.update);
// Order-এর অটো SMS (confirm, thank you)
router.get("/admin/order-sms", authenticate, authorize("INTEGRATION_MANAGE"), integrationController.getOrderSms);
router.put("/admin/order-sms", authenticate, authorize("INTEGRATION_MANAGE"), validateRequest(integrationValidation.orderSms), integrationController.updateOrderSms);
// Order-এর অটো Email (order হলে, delivered হলে)
router.get("/admin/order-email", authenticate, authorize("INTEGRATION_MANAGE"), integrationController.getOrderEmail);
router.put("/admin/order-email", authenticate, authorize("INTEGRATION_MANAGE"), validateRequest(integrationValidation.orderEmail), integrationController.updateOrderEmail);
router.post("/admin/order-email/preview", authenticate, authorize("INTEGRATION_MANAGE"), validateRequest(integrationValidation.orderEmailPreview), integrationController.previewOrderEmail);
router.post("/admin/order-email/test", authenticate, authorize("INTEGRATION_MANAGE"), testLimit, validateRequest(integrationValidation.orderEmailTest), integrationController.testOrderEmail);
router.post("/admin/test/email", ...admin, testLimit, integrationController.testEmail);
router.post("/admin/test/sms", ...admin, testLimit, integrationController.testSms);
router.get("/admin/sms/balance", ...admin, testLimit, integrationController.smsBalance);
// Facebook review: তালিকা, এখনই sync, লুকানো/দেখানো
router.get("/admin/facebook-reviews", authenticate, authorize("INTEGRATION_MANAGE"), integrationController.fbReviewsAdmin);
router.post("/admin/facebook-reviews/sync", authenticate, authorize("INTEGRATION_MANAGE"), testLimit, integrationController.fbReviewsSync);
router.patch("/admin/facebook-reviews/:id", authenticate, authorize("INTEGRATION_MANAGE"), integrationController.fbReviewHide);

export const integrationRoutes = router;
