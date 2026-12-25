import { Router } from "express";
import { categoryController } from "./category.controllers";
import { categoryValidation } from "./category.validation";
import { authenticate } from "../../middlewares/authenticate";
import { authorize } from "../../middlewares/authorize";
import { parseMultipart } from "../../middlewares/parseMultipart";
import { upload } from "../../helpers/fileUploaders";

const router = Router();

// Public (নির্দিষ্ট path আগে)
router.get("/tree", categoryController.getTree);
router.get("/header", categoryController.getHeaderMenu);
router.get("/featured", categoryController.getFeatured);
router.get("/search", categoryController.search);
router.get("/slug/:slug", categoryController.getBySlug);

// Admin
router.get("/", authenticate, authorize("CATEGORY_MANAGE"), categoryController.getAllForAdmin);
router.post("/", authenticate, authorize("CATEGORY_MANAGE"), upload.single("image"), parseMultipart(categoryValidation.create), categoryController.create);
router.patch("/:id", authenticate, authorize("CATEGORY_MANAGE"), upload.single("image"), parseMultipart(categoryValidation.update), categoryController.update);
router.delete("/:id", authenticate, authorize("CATEGORY_MANAGE"), categoryController.remove);

export const categoryRoutes = router;
