import { Router } from "express";
import { staffController } from "./staff.controllers";
import { staffValidation } from "./staff.validation";
import { authenticate } from "../../middlewares/authenticate";
import { authorize } from "../../middlewares/authorize";
import { validateRequest } from "../../middlewares/validateRequest";
import { confirmPassword, confirmPasswordLimiter, freshAdmin } from "../../middlewares/sensitive";

const router = Router();

// শুধু ADMIN (database থেকেও যাচাই)। Account বানানো আর password বদলাতে admin-এর নিজের password লাগে।
router.use(authenticate, authorize("STAFF_MANAGE"), freshAdmin);
const confirm = [confirmPasswordLimiter, confirmPassword];

router.get("/roles", staffController.getRoles);
router.post("/roles", validateRequest(staffValidation.role), staffController.createRole);
router.patch("/roles/:id", validateRequest(staffValidation.role), staffController.updateRole);
router.delete("/roles/:id", staffController.removeRole);

router.get("/", staffController.getStaff);
router.post("/", ...confirm, validateRequest(staffValidation.createStaff), staffController.createStaff);
router.patch("/:id", validateRequest(staffValidation.updateStaff), staffController.updateStaff);
router.patch("/:id/password", ...confirm, validateRequest(staffValidation.setPassword), staffController.setPassword);
router.delete("/:id", ...confirm, staffController.removeStaff);

export const staffRoutes = router;
