import { NextFunction, Request, Response } from "express";
import { ApiError } from "../../helpers/ApiError";
import { audit, lastChange } from "../../middlewares/sensitive";
import { mailer } from "../../utils/mailer";
import { emailLogoDataUrl, LOGO_SRC } from "../../utils/emailLogo";
import { smsSender } from "../../utils/sms";
import { integrationService } from "./integration.services";
import { integrationValidation } from "./integration.validation";
import { facebookReviewService } from "./facebookReviews";
import { renderOrderEmail, SAMPLE_ORDER } from "../Order/order.email";

type Handler = (req: Request) => Promise<{ status?: number; message: string; data: unknown }>;

const handle = (fn: Handler) => async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { status = 200, message, data } = await fn(req);
        res.status(status).json({ success: true, message, data });
    } catch (error) {
        next(error);
    }
};

const getOrderSms = handle(async () => ({ message: "Retrieved successfully", data: await integrationService.getOrderSms() }));
const updateOrderSms = handle(async (req) => {
    const data = await integrationService.updateOrderSms(req.body);
    await audit(req, "integrations.orderSms", Object.keys(req.body));
    return { message: "Order SMS saved", data };
});
const getOrderEmail = handle(async () => ({ message: "Retrieved successfully", data: await integrationService.getOrderEmail() }));
const updateOrderEmail = handle(async (req) => {
    const data = await integrationService.updateOrderEmail(req.body);
    await audit(req, "integrations.orderEmail", Object.keys(req.body));
    return { message: "Order email saved", data };
});
// নমুনা order দিয়ে email কেমন দেখাবে
const previewOrderEmail = handle(async (req) => {
    const { subject, html } = renderOrderEmail(req.body.template, SAMPLE_ORDER, await emailLogoDataUrl());
    return { message: "Preview ready", data: { subject, html } };
});
const testOrderEmail = handle(async (req) => {
    const { subject, html, text } = renderOrderEmail(req.body.template, SAMPLE_ORDER, LOGO_SRC);
    try {
        await mailer.sendMail({ to: req.body.to, subject: `[Test] ${subject}`, html, text });
    } catch (error) {
        throw new ApiError(400, `Email failed: ${error instanceof Error ? error.message : "unknown error"}`);
    }
    return { message: `Test email sent to ${req.body.to}`, data: null };
});
const getPublic = handle(async () => ({ message: "Retrieved successfully", data: await integrationService.getPublic() }));
const getForAdmin = handle(async () => ({
    message: "Retrieved successfully",
    data: { ...(await integrationService.getForAdmin()), lastChange: await lastChange("integrations.update") },
}));
const update = handle(async (req) => {
    const { settings, changed } = await integrationService.update(req.body);
    await audit(req, "integrations.update", changed);
    return { message: "Settings saved", data: { ...settings, lastChange: await lastChange("integrations.update") } };
});
const testEmail = handle(async (req) => {
    const { to } = integrationValidation.testEmail.parse(req.body);
    try {
        await mailer.sendTestEmail(to);
    } catch (error) {
        throw new ApiError(502, `Email failed: ${error instanceof Error ? error.message.slice(0, 160) : "unknown error"}`);
    }
    return { message: `Test email sent to ${to}`, data: null };
});
const testSms = handle(async (req) => {
    const { to } = integrationValidation.testSms.parse(req.body);
    const info = await smsSender.sendTest(to, "bgp.com.bd: SMS setup ঠিক আছে।");
    return { message: `Test SMS sent to ${to}`, data: { info } };
});

const smsBalance = handle(async () => ({ message: "Retrieved successfully", data: { balance: await smsSender.balance() } }));

const fbReviewsPublic = handle(async () => ({ message: "Retrieved successfully", data: await facebookReviewService.listPublic() }));
const fbReviewsAdmin = handle(async () => ({ message: "Retrieved successfully", data: await facebookReviewService.listAdmin() }));
const fbReviewsSync = handle(async () => {
    const r = await facebookReviewService.sync();
    return { message: `Synced: ${r.total} review(s), ${r.added} new`, data: r };
});
const fbReviewHide = handle(async (req) => {
    const id = String(req.params.id);
    if (!/^[a-f\d]{24}$/i.test(id)) throw new ApiError(400, "Invalid id");
    const hidden = Boolean((req.body as { hidden?: unknown })?.hidden);
    return { message: hidden ? "Review hidden" : "Review shown", data: await facebookReviewService.setHidden(id, hidden) };
});

export const integrationController = {
    getPublic,
    getForAdmin,
    update,
    getOrderSms,
    updateOrderSms,
    getOrderEmail,
    updateOrderEmail,
    previewOrderEmail,
    testOrderEmail,
    testEmail,
    testSms,
    smsBalance,
    fbReviewsPublic,
    fbReviewsAdmin,
    fbReviewsSync,
    fbReviewHide,
};
