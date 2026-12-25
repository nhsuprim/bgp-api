import { Router } from "express";
import rateLimit from "express-rate-limit";
import { authenticate, optionalAuth } from "../../middlewares/authenticate";
import { authorize } from "../../middlewares/authorize";
import { validateRequest } from "../../middlewares/validateRequest";
import { orderController } from "./order.controllers";
import { orderValidation } from "./order.validation";
import { billController } from "../Bill/bill.controllers";

const router = Router();

const limit = (max: number, message: string) =>
    rateLimit({ windowMs: 60 * 60 * 1000, limit: max, standardHeaders: "draft-8", legacyHeaders: false, message: { success: false, message, data: null } });

// Public: checkout আর track (login ছাড়াও order করা যায়)
router.get("/checkout-settings", orderController.getCheckoutSettings);
router.post("/", limit(20, "Too many orders. Please try again later"), optionalAuth, validateRequest(orderValidation.create), orderController.create);
router.get("/track", limit(60, "Too many tries. Please try again later"), orderController.track);
router.get("/my/:orderNumber", authenticate, authorize("ORDER_VIEW_OWN"), orderController.getMine);

// Admin (নির্দিষ্ট path গুলো /:id-এর উপরে)
router.get("/admin", authenticate, authorize("ORDER_MANAGE"), orderController.getAllForAdmin);
router.post("/admin", authenticate, authorize("ORDER_MANAGE"), validateRequest(orderValidation.adminCreate), orderController.adminCreate);
router.get("/admin/products", authenticate, authorize("ORDER_MANAGE"), orderController.searchProducts);
// Invoice ছাপা হয় Bill section-এর নকশায়; order দেখার permission থাকলেই নকশা পড়া যায়
router.get("/admin/invoice-design", authenticate, authorize("ORDER_MANAGE"), billController.getSettings);
router.get("/admin/settings", authenticate, authorize("ORDER_MANAGE"), orderController.getSettings);
router.put("/admin/settings", authenticate, authorize("ORDER_MANAGE"), validateRequest(orderValidation.settings), orderController.updateSettings);
router.get("/admin/reports/sales", authenticate, authorize("REPORT_VIEW"), orderController.getSalesReport);
router.get("/admin/reports/funnel", authenticate, authorize("REPORT_VIEW"), orderController.getFunnel);
router.get("/admin/overview", authenticate, authorize("REPORT_VIEW"), orderController.getOverview);
router.get("/admin/:id", authenticate, authorize("ORDER_MANAGE"), orderController.getByIdForAdmin);
router.patch("/:id/status", authenticate, authorize("ORDER_MANAGE"), validateRequest(orderValidation.statusBody), orderController.setStatus);
router.patch("/:id/payment", authenticate, authorize("ORDER_MANAGE"), validateRequest(orderValidation.paymentBody), orderController.setPayment);
router.delete("/:id/customer-images", authenticate, authorize("ORDER_MANAGE"), validateRequest(orderValidation.customerImagesBody), orderController.deleteCustomerImages);
router.patch("/:id", authenticate, authorize("ORDER_MANAGE"), validateRequest(orderValidation.updateBody), orderController.update);

export const orderRoutes = router;
