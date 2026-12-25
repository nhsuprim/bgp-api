import { Router } from "express";
import { addressController } from "./address.controllers";
import { addressValidation } from "./address.validation";
import { authenticate } from "../../middlewares/authenticate";
import { authorize } from "../../middlewares/authorize";
import { validateRequest } from "../../middlewares/validateRequest";

const router = Router();

router.use(authenticate, authorize("ADDRESS_MANAGE"));

router.get("/", addressController.getAll);
router.post("/", validateRequest(addressValidation.create), addressController.create);
// নির্দিষ্ট path আগে, তারপর /:id
router.patch("/:id/default", addressController.setDefault);
router.patch("/:id", validateRequest(addressValidation.update), addressController.update);
router.delete("/:id", addressController.remove);

export const addressRoutes = router;
