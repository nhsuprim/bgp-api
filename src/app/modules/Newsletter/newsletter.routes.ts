import { Router } from "express";
import rateLimit from "express-rate-limit";
import { newsletterController } from "./newsletter.controllers";
import { newsletterValidation } from "./newsletter.validation";
import { validateRequest } from "../../middlewares/validateRequest";

const router = Router();

const limiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 10, standardHeaders: "draft-8", legacyHeaders: false });

router.post("/subscribe", limiter, validateRequest(newsletterValidation.subscribe), newsletterController.subscribe);

export const newsletterRoutes = router;
