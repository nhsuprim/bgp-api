import { Router } from "express";
import { pageController } from "./page.controllers";
import { pageValidation } from "./page.validation";
import { authenticate } from "../../middlewares/authenticate";
import { authorize } from "../../middlewares/authorize";
import { validateRequest } from "../../middlewares/validateRequest";

const router = Router();

// Public (নির্দিষ্ট path আগে)
router.get("/slugs", pageController.getPublishedSlugs);
router.get("/public", pageController.getPublicList);
router.get("/slug/:slug", pageController.getBySlug);

// Admin
router.get("/", authenticate, authorize("PAGE_MANAGE"), pageController.getAll);
router.post("/", authenticate, authorize("PAGE_MANAGE"), validateRequest(pageValidation.create), pageController.create);
router.get("/:id", authenticate, authorize("PAGE_MANAGE"), pageController.getById);
router.patch("/:id", authenticate, authorize("PAGE_MANAGE"), validateRequest(pageValidation.update), pageController.update);
router.delete("/:id", authenticate, authorize("PAGE_MANAGE"), pageController.remove);

export const pageRoutes = router;
