import { Router } from "express";
import { reviewController } from "./review.controllers";
import { reviewValidation } from "./review.validation";
import { authenticate } from "../../middlewares/authenticate";
import { authorize } from "../../middlewares/authorize";
import { validateRequest } from "../../middlewares/validateRequest";

const router = Router();

// Public
router.get("/product/:productId", reviewController.getForProduct);

// Customer
router.post("/", authenticate, authorize("REVIEW_WRITE"), validateRequest(reviewValidation.create), reviewController.create);

// Admin
router.get("/", authenticate, authorize("REVIEW_MANAGE"), reviewController.getAllForAdmin);
router.patch("/:id/approve", authenticate, authorize("REVIEW_MANAGE"), validateRequest(reviewValidation.approveBody), reviewController.setApproved);
router.delete("/:id", authenticate, authorize("REVIEW_MANAGE"), reviewController.remove);

export const reviewRoutes = router;
