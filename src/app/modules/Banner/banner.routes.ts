import { Router } from "express";
import { bannerController } from "./banner.controllers";
import { bannerValidation } from "./banner.validation";
import { authenticate } from "../../middlewares/authenticate";
import { authorize } from "../../middlewares/authorize";
import { validateRequest } from "../../middlewares/validateRequest";
import { parseMultipart } from "../../middlewares/parseMultipart";
import { upload } from "../../helpers/fileUploaders";

const router = Router();

// Public (নির্দিষ্ট path আগে)
router.get("/home", bannerController.getHome);

// Admin
router.get("/", authenticate, authorize("BANNER_MANAGE"), bannerController.getAll);
router.post("/", authenticate, authorize("BANNER_MANAGE"), upload.single("image"), parseMultipart(bannerValidation.create), bannerController.create);
router.patch("/reorder", authenticate, authorize("BANNER_MANAGE"), validateRequest(bannerValidation.reorder), bannerController.reorder);
router.patch("/:id/side", authenticate, authorize("BANNER_MANAGE"), bannerController.setSide);
router.patch("/:id", authenticate, authorize("BANNER_MANAGE"), upload.single("image"), parseMultipart(bannerValidation.update), bannerController.update);
router.delete("/:id", authenticate, authorize("BANNER_MANAGE"), bannerController.remove);

export const bannerRoutes = router;
