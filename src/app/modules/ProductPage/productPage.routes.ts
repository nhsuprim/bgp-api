import { Router } from "express";
import { productPageController } from "./productPage.controllers";
import { productPageValidation } from "./productPage.validation";
import { authenticate } from "../../middlewares/authenticate";
import { authorize } from "../../middlewares/authorize";
import { validateRequest } from "../../middlewares/validateRequest";

const router = Router();

router.get("/", productPageController.getPublic);
router.get("/admin", authenticate, authorize("PRODUCT_MANAGE"), productPageController.getForAdmin);
router.put("/", authenticate, authorize("PRODUCT_MANAGE"), validateRequest(productPageValidation.update), productPageController.update);

export const productPageRoutes = router;
