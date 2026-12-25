import { Router } from "express";
import rateLimit from "express-rate-limit";
import { authenticate } from "../../middlewares/authenticate";
import { authorize } from "../../middlewares/authorize";
import { confirmPassword, confirmPasswordLimiter, freshAdmin } from "../../middlewares/sensitive";
import { validateRequest } from "../../middlewares/validateRequest";
import { courierController } from "./courier.controllers";
import { courierValidation } from "./courier.validation";

const router = Router();

const keys = [authenticate, authorize("INTEGRATION_MANAGE"), freshAdmin];
router.get("/admin/settings", ...keys, courierController.getSettings);
router.put("/admin/settings", ...keys, confirmPasswordLimiter, confirmPassword, validateRequest(courierValidation.settings), courierController.updateSettings);
router.get("/admin/options", authenticate, authorize("ORDER_MANAGE"), courierController.options);
router.get("/admin/redx/areas", authenticate, authorize("ORDER_MANAGE"), courierController.redxAreas);
router.post("/admin/orders/:id/send", authenticate, authorize("ORDER_MANAGE"), validateRequest(courierValidation.send), courierController.send);
router.post("/admin/orders/:id/refresh", authenticate, authorize("ORDER_MANAGE"), courierController.refresh);

router.patch("/admin/orders/:id/shipment", authenticate, authorize("ORDER_MANAGE"), courierController.updateShipment);
router.get("/admin/payouts", authenticate, authorize("ORDER_MANAGE"), courierController.payouts);
router.post("/admin/payouts/mark-paid", authenticate, authorize("ORDER_MANAGE"), courierController.markPaid);
router.post("/admin/payouts/sync", authenticate, authorize("ORDER_MANAGE"), courierController.syncPayouts);
router.post("/admin/webhook/rotate", ...keys, confirmPasswordLimiter, confirmPassword, courierController.rotateWebhook);

// Courier-এর webhook: login নেই, URL-এর গোপন token দিয়ে যাচাই
const hookLimit = rateLimit({ windowMs: 60 * 1000, limit: 300, standardHeaders: "draft-8", legacyHeaders: false });
router.post("/webhook/:provider/:token", hookLimit, courierController.webhook);

export const courierRoutes = router;
