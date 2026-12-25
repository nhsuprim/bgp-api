import { NextFunction, Request, Response } from "express";
import { couponService } from "./coupon.services";
import { couponValidation } from "./coupon.validation";

type Handler = (req: Request) => Promise<{ status?: number; message: string; data: unknown }>;

const handle = (fn: Handler) => async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { status = 200, message, data } = await fn(req);
        res.status(status).json({ success: true, message, data });
    } catch (error) {
        next(error);
    }
};

const id = (req: Request) => couponValidation.idParam.parse(req.params).id;

const apply = handle(async (req) => ({ message: "Coupon applied", data: await couponService.preview(req.body) }));
const getAll = handle(async (req) => ({ message: "Retrieved successfully", data: await couponService.getAll(couponValidation.listQuery.parse(req.query)) }));
const getById = handle(async (req) => ({ message: "Retrieved successfully", data: await couponService.getById(id(req)) }));
const create = handle(async (req) => ({ status: 201, message: "Coupon created", data: await couponService.create(req.body) }));
const update = handle(async (req) => ({ message: "Coupon updated", data: await couponService.update(id(req), req.body) }));
const setActive = handle(async (req) => ({ message: "Coupon updated", data: await couponService.setActive(id(req), Boolean(req.body?.isActive)) }));
const remove = handle(async (req) => ({ message: "Coupon deleted", data: await couponService.remove(id(req)) }));

export const couponController = { apply, getAll, getById, create, update, setActive, remove };
