import { Router } from "express";
import { customerController } from "./customer.controllers";
import { customerValidation } from "./customer.validation";
import { authenticate } from "../../middlewares/authenticate";
import { authorize } from "../../middlewares/authorize";
import { validateRequest } from "../../middlewares/validateRequest";

const router = Router();

router.use(authenticate);

router.get("/dashboard", authorize("ORDER_VIEW_OWN", "WISHLIST_VIEW_OWN"), customerController.getDashboard);
router.get("/orders", authorize("ORDER_VIEW_OWN"), customerController.getMyOrders);
router.get("/wishlist", authorize("WISHLIST_VIEW_OWN"), customerController.getMyWishlist);
router.delete("/wishlist/:productId", authorize("WISHLIST_VIEW_OWN"), customerController.removeFromWishlist);
router.patch("/profile", authorize("PROFILE_MANAGE"), validateRequest(customerValidation.updateProfile), customerController.updateProfile);
router.patch("/change-password", authorize("PROFILE_MANAGE"), validateRequest(customerValidation.changePassword), customerController.changePassword);
router.delete("/account", authorize("PROFILE_MANAGE"), validateRequest(customerValidation.deleteAccount), customerController.deleteAccount);

export const customerRoutes = router;
