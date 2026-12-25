import { NextFunction, Request, Response } from "express";
import { ApiError } from "../../helpers/ApiError";
import { billService, BillImageField } from "./bill.services";
import { billValidation } from "./bill.validation";

type Handler = (req: Request) => Promise<{ status?: number; message: string; data: unknown }>;

const handle = (fn: Handler) => async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { status = 200, message, data } = await fn(req);
        res.status(status).json({ success: true, message, data });
    } catch (error) {
        next(error);
    }
};

const id = (req: Request) => billValidation.idParam.parse(req.params).id;
const label = (req: Request) => (req.body?.type === "CHALLAN" ? "Challan" : "Bill");

const getAll = handle(async (req) => ({ message: "Retrieved successfully", data: await billService.getAll(billValidation.listQuery.parse(req.query)) }));
const getById = handle(async (req) => ({ message: "Retrieved successfully", data: await billService.getById(id(req)) }));
const create = handle(async (req) => ({ status: 201, message: `${label(req)} created`, data: await billService.create(req.body, req.user?.userId) }));
const update = handle(async (req) => ({ message: `${label(req)} updated`, data: await billService.update(id(req), req.body) }));
const remove = handle(async (req) => ({ message: "Deleted", data: await billService.remove(id(req)) }));
const searchProducts = handle(async (req) => ({ message: "Retrieved successfully", data: await billService.searchProducts(billValidation.productQuery.parse(req.query).q) }));
const getSettings = handle(async () => ({ message: "Retrieved successfully", data: await billService.getSettings() }));
const updateSettings = handle(async (req) => ({ message: "Bill design saved", data: await billService.updateSettings(req.body) }));

const imageField = (req: Request): BillImageField => {
    const f = req.params.field;
    if (f !== "logo" && f !== "watermark") throw new ApiError(400, "Unknown image");
    return f;
};
const setImage = handle(async (req) => {
    const file = (req as Request & { file?: Express.Multer.File }).file;
    if (!file) throw new ApiError(400, "Choose an image to upload");
    return { message: "Image uploaded", data: await billService.setImage(imageField(req), file) };
});
const removeImage = handle(async (req) => ({ message: "Image removed", data: await billService.removeImage(imageField(req)) }));

export const billController = { getAll, getById, create, update, remove, searchProducts, getSettings, updateSettings, setImage, removeImage };
