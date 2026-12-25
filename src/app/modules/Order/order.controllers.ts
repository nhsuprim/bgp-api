import { NextFunction, Request, Response } from "express";
import { orderService } from "./order.services";
import { orderReports } from "./order.reports";
import { orderValidation } from "./order.validation";

type Handler = (req: Request) => Promise<{ status?: number; message: string; data: unknown }>;

// প্রতিটা controller: try { ... } catch (e) { next(e) }
const handle = (fn: Handler) => async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { status = 200, message, data } = await fn(req);
        res.status(status).json({ success: true, message, data });
    } catch (error) {
        next(error);
    }
};

const getCheckoutSettings = handle(async () => ({ message: "Retrieved successfully", data: await orderService.getCheckoutSettings() }));

// Meta-র _fbp/_fbc cookie: "fb.1.<time>.<id>" ধরনের, অন্য কিছু নিই না
const metaCookie = (v: unknown) => (typeof v === "string" && /^fb\.\d\.\d+\.[\w.-]{1,180}$/.test(v) ? v : null);

const create = handle(async (req) => ({
    status: 201,
    message: "Order placed successfully",
    data: await orderService.create(req.body, req.user?.userId ?? null, req.ip ?? null, {
        userAgent: req.get("user-agent")?.slice(0, 400) ?? null,
        // API অন্য domain-এ থাকলে cookie আসে না, তাই browser header-এও পাঠায়
        fbp: metaCookie(req.cookies?._fbp ?? req.get("x-fbp")),
        fbc: metaCookie(req.cookies?._fbc ?? req.get("x-fbc")),
    }),
}));

const track = handle(async (req) => {
    const { orderNumber, phone } = orderValidation.track.parse(req.query);
    return { message: "Retrieved successfully", data: await orderService.track(orderNumber, phone) };
});

const getMine = handle(async (req) => {
    const { orderNumber } = orderValidation.numberParam.parse(req.params);
    return { message: "Retrieved successfully", data: await orderService.getMine(req.user!.userId, orderNumber) };
});

const getAllForAdmin = handle(async (req) => ({ message: "Retrieved successfully", data: await orderService.getAllForAdmin(orderValidation.adminListQuery.parse(req.query)) }));

const getByIdForAdmin = handle(async (req) => {
    const { id } = orderValidation.idParam.parse(req.params);
    return { message: "Retrieved successfully", data: await orderService.getByIdForAdmin(id) };
});

const setStatus = handle(async (req) => {
    const { id } = orderValidation.idParam.parse(req.params);
    const data = await orderService.setStatus(id, req.body.status, req.body.note, req.user!.userId, req.body.force);
    return { message: `Order marked as ${data.status.toLowerCase()}`, data };
});

const setPayment = handle(async (req) => {
    const { id } = orderValidation.idParam.parse(req.params);
    return { message: "Payment status updated", data: await orderService.setPayment(id, req.body.paymentStatus, req.body.transactionId) };
});

const deleteCustomerImages = handle(async (req) => {
    const { id } = orderValidation.idParam.parse(req.params);
    const { removed } = await orderService.deleteCustomerImages(id, req.body.publicId, req.user!.userId);
    return { message: removed > 1 ? `${removed} photos deleted` : "Photo deleted", data: { removed } };
});

const update = handle(async (req) => {
    const { id } = orderValidation.idParam.parse(req.params);
    return { message: "Order updated", data: await orderService.update(id, req.body, req.user!.userId) };
});

const adminCreate = handle(async (req) => ({ status: 201, message: "Order created", data: await orderService.adminCreate(req.body, req.user!.userId) }));

const searchProducts = handle(async (req) => ({
    message: "Retrieved successfully",
    data: await orderService.searchProducts(orderValidation.productSearch.parse(req.query).q),
}));

const getSettings = handle(async () => ({ message: "Retrieved successfully", data: await orderService.getSettings() }));
const updateSettings = handle(async (req) => ({ message: "Checkout settings saved", data: await orderService.updateSettings(req.body) }));

const getSalesReport = handle(async (req) => ({ message: "Retrieved successfully", data: await orderReports.getSalesReport(orderValidation.reportQuery.parse(req.query)) }));
const getFunnel = handle(async (req) => ({ message: "Retrieved successfully", data: await orderReports.getFunnel(orderValidation.reportQuery.parse(req.query)) }));
const getOverview = handle(async () => ({ message: "Retrieved successfully", data: await orderReports.getOverview() }));

export const orderController = {
    getCheckoutSettings,
    create,
    adminCreate,
    searchProducts,
    track,
    getMine,
    getAllForAdmin,
    getByIdForAdmin,
    setStatus,
    setPayment,
    update,
    deleteCustomerImages,
    getSettings,
    updateSettings,
    getSalesReport,
    getFunnel,
    getOverview,
};
