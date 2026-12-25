import { NextFunction, Request, Response } from "express";
import { prisma } from "../../shared/prisma";
import { courierService } from "./courier.services";
import { getCourierSettingsForAdmin, rotateWebhookToken, updateCourierSettings } from "./courier.settings";
import { API_PROVIDERS, ApiProvider } from "./courier.validation";
import { courierValidation } from "./courier.validation";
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

const id = (req: Request) => courierValidation.idParam.parse(req.params).id;
const adminName = async (userId: string) => (await prisma.user.findUnique({ where: { id: userId }, select: { name: true } }))?.name ?? "Admin";

const getSettings = handle(async () => ({
    message: "Retrieved successfully",
    data: { ...(await getCourierSettingsForAdmin()), lastChange: await lastChange("courier.settings") },
}));
const updateSettings = handle(async (req) => {
    const data = await updateCourierSettings(req.body);
    const secrets = Object.keys(req.body).filter((k) => /(Key|Secret|Token|Password|Username|ClientId|Context)$/.test(k) && req.body[k]);
    await audit(req, "courier.settings", ["settings", ...secrets]);
    return { message: "Courier settings saved", data: { ...data, lastChange: await lastChange("courier.settings") } };
});
const options = handle(async () => ({ message: "Retrieved successfully", data: await courierService.options() }));
const send = handle(async (req) => ({ message: "Sent to courier", data: await courierService.send(id(req), req.body, await adminName(req.user!.userId)) }));
const refresh = handle(async (req) => ({ message: "Courier status updated", data: await courierService.refresh(id(req), await adminName(req.user!.userId)) }));
const redxAreas = handle(async (req) => ({ message: "Retrieved successfully", data: await courierService.redxAreas(courierValidation.areaQuery.parse(req.query).district) }));

const updateShipment = handle(async (req) => ({
    message: "Courier info saved",
    data: await courierService.updateShipment(id(req), courierValidation.shipmentUpdate.parse(req.body), await adminName(req.user!.userId)),
}));
const payouts = handle(async (req) => ({ message: "Retrieved successfully", data: await courierService.payouts(courierValidation.payoutQuery.parse(req.query)) }));
const markPaid = handle(async (req) => {
    const { ids, payoutRef, payoutAt } = courierValidation.payoutMark.parse(req.body);
    return { message: "Marked as paid", data: await courierService.markPaid(ids, payoutRef, payoutAt, await adminName(req.user!.userId)) };
});
const syncPayouts = handle(async () => ({ message: "Synced with courier", data: { updated: await courierService.syncSteadfastPayouts() } }));
const rotateWebhook = handle(async (req) => {
    await rotateWebhookToken();
    await audit(req, "courier.settings", ["webhookToken"]);
    return { message: "New webhook link created. Update it in every courier panel", data: await getCourierSettingsForAdmin() };
});

// Courier-এর panel থেকে আসা খবর (login ছাড়া, URL-এর token দিয়ে যাচাই)
const webhook = async (req: Request, res: Response) => {
    const provider = String(req.params.provider ?? "").toUpperCase() as ApiProvider;
    const token = String(req.params.token ?? "");
    if (!(API_PROVIDERS as readonly string[]).includes(provider) || token.length < 10 || token.length > 100) {
        return res.status(404).json({ success: false, message: "Not found", data: null });
    }
    // Steadfast token-টা Authorization header-এও পাঠাতে পারে; URL-এরটাই আসল যাচাই
    const body = (req.body && typeof req.body === "object" ? req.body : {}) as Record<string, unknown>;
    try {
        const result = await courierService.webhook(provider, token, body);
        if (provider === "PATHAO") {
            if (result.pathaoSecret) res.setHeader("X-Pathao-Merchant-Webhook-Integration-Secret", result.pathaoSecret);
            return res.status(202).json({ success: true, message: "Accepted", data: null });
        }
        return res.status(200).json({ status: "success", success: true, message: result.matched ? "Updated" : "No matching order", data: null });
    } catch (error) {
        const status = (error as { statusCode?: number }).statusCode === 401 ? 401 : 500;
        if (status === 500) console.error(`Courier webhook ${provider}:`, error instanceof Error ? error.message : error);
        return res.status(status).json({ success: false, message: status === 401 ? "Invalid webhook link" : "Could not process", data: null });
    }
};

export const courierController = { getSettings, updateSettings, options, send, refresh, redxAreas, updateShipment, payouts, markPaid, syncPayouts, rotateWebhook, webhook };
