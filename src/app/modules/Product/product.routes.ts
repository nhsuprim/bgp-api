import { Router } from "express";
import { productController } from "./product.controllers";
import { productValidation } from "./product.validation";
import { authenticate } from "../../middlewares/authenticate";
import { authorize } from "../../middlewares/authorize";
import { validateRequest } from "../../middlewares/validateRequest";
import { parseMultipart } from "../../middlewares/parseMultipart";
import { upload } from "../../helpers/fileUploaders";

const router = Router();

// Public (নির্দিষ্ট path আগে)
router.get("/", productController.getList);
router.get("/home", productController.getHomeSections);
router.get("/slugs", productController.getSlugs);
router.get("/feed/meta.xml", productController.getMetaFeed);
router.get("/slug/:slug", productController.getBySlug);
router.get("/slug/:slug/related", productController.getRelated);

// Admin
router.get("/admin", authenticate, authorize("PRODUCT_MANAGE"), productController.getAllForAdmin);
router.get("/admin/:id", authenticate, authorize("PRODUCT_MANAGE"), productController.getByIdForAdmin);
router.post("/", authenticate, authorize("PRODUCT_MANAGE"), upload.array("images", 10), parseMultipart(productValidation.create), productController.create);
router.patch("/:id/status", authenticate, authorize("PRODUCT_MANAGE"), validateRequest(productValidation.statusBody), productController.setStatus);
router.patch("/:id", authenticate, authorize("PRODUCT_MANAGE"), upload.array("images", 10), parseMultipart(productValidation.update), productController.update);
router.delete("/:id", authenticate, authorize("PRODUCT_MANAGE"), productController.remove);

export const productRoutes = router;
