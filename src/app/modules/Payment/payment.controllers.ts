import { NextFunction, Request, Response } from "express";
import { prisma } from "../../shared/prisma";
import { bkash } from "./bkash";
import { paymentService } from "./payment.services";
import { getGatewaySettingsForAdmin, updateGatewaySettings } from "./payment.settings";
import { paymentValidation } from "./payment.validation";
import { audit, lastChange } from "../../middlewares/sensitive";

type Handler = (req: Request) => Promise<{ status?: number; message: string; data: unknown }>;

const handle = (fn: Handler) => async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { status = 200, message, data } = await fn(req);
        res.status(status).json({ success: true, message, data });
    } catch (error) {
        next(error);
    }
};

const id = (req: Request) => paymentValidation.idParam.parse(req.params).id;
const adminName = async (userId: string) => (await prisma.user.findUnique({ where: { id: userId }, select: { name: true } }))?.name ?? "Admin";

const start = handle(async (req) => ({ message: "Redirecting to payment", data: await paymentService.start(req.body, req.ip ?? "", String(req.headers["user-agent"] ?? "")) }));

// Gateway থেকে ফেরা: সবসময় আমাদের site-এ redirect
const bkashCallback = async (req: Request, res: Response) => res.redirect(303, await paymentService.bkashCallback(req.query));
const nagadCallback = async (req: Request, res: Response) => res.redirect(303, await paymentService.nagadCallback(req.query));

const SECRET_FIELDS = ["bkashAppKey", "bkashAppSecret", "bkashUsername", "bkashPassword", "nagadPublicKey", "nagadPrivateKey"];

const getSettings = handle(async () => ({
    message: "Retrieved successfully",
    data: { ...(await getGatewaySettingsForAdmin()), lastChange: await lastChange("payment.settings") },
}));
const updateSettings = handle(async (req) => {
    const data = await updateGatewaySettings(req.body);
    // কোন key বদলাল শুধু তার নাম log-এ
    await audit(req, "payment.settings", ["settings", ...SECRET_FIELDS.filter((k) => req.body[k])]);
    return { message: "Payment settings saved", data: { ...data, lastChange: await lastChange("payment.settings") } };
});
const testBkash = handle(async () => ({ message: "bKash connected successfully", data: await bkash.testConnection() }));
const recheck = handle(async (req) => {
    const data = await paymentService.recheck(id(req));
    return { message: data.message, data };
});
const refund = handle(async (req) => {
    const data = await paymentService.refund(id(req), req.body, await adminName(req.user!.userId));
    await audit(req, "payment.refund", [data.orderNumber]);
    return { message: "Refund completed", data };
});

export const paymentController = { start, bkashCallback, nagadCallback, getSettings, updateSettings, testBkash, recheck, refund };
