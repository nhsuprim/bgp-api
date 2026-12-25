import { Router } from "express";
import { settingsController } from "./settings.controllers";
import { settingsValidation } from "./settings.validation";
import { authenticate } from "../../middlewares/authenticate";
import { authorize } from "../../middlewares/authorize";
import { parseMultipart } from "../../middlewares/parseMultipart";
import { upload } from "../../helpers/fileUploaders";

const router = Router();

router.get("/", settingsController.get);
router.patch(
    "/",
    authenticate,
    authorize("SETTINGS_MANAGE"),
    upload.fields([
        { name: "headerLogo", maxCount: 1 },
        { name: "footerLogo", maxCount: 1 },
        { name: "favicon", maxCount: 1 },
        { name: "ogImage", maxCount: 1 },
    ]),
    parseMultipart(settingsValidation.update),
    settingsController.update,
);

router.delete("/images/:field", authenticate, authorize("SETTINGS_MANAGE"), settingsController.removeImage);

export const settingsRoutes = router;
