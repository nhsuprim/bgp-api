import { Router } from "express";
import { authenticate } from "../../middlewares/authenticate";
import { authorize } from "../../middlewares/authorize";
import { validateRequest } from "../../middlewares/validateRequest";
import { upload } from "../../helpers/fileUploaders";
import { billController } from "./bill.controllers";
import { billValidation } from "./bill.validation";

const router = Router();

// সব route শুধু admin/staff (BILL_MANAGE)
router.use(authenticate, authorize("BILL_MANAGE"));

router.get("/products", billController.searchProducts);
router.get("/settings", billController.getSettings);
router.put("/settings", validateRequest(billValidation.settings), billController.updateSettings);
// field = logo | watermark, multipart "image"
router.post("/settings/images/:field", upload.single("image"), billController.setImage);
router.delete("/settings/images/:field", billController.removeImage);
router.get("/", billController.getAll);
router.post("/", validateRequest(billValidation.body), billController.create);
router.get("/:id", billController.getById);
router.put("/:id", validateRequest(billValidation.body), billController.update);
router.delete("/:id", billController.remove);

export const billRoutes = router;
