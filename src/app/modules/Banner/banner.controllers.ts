import { NextFunction, Request, Response } from "express";
import { bannerService } from "./banner.services";
import { bannerValidation } from "./banner.validation";

const getHome = async (_req: Request, res: Response, next: NextFunction) => {
    try {
        const result = await bannerService.getHome();
        res.status(200).json({ success: true, message: "Retrieved successfully", data: result });
    } catch (error) {
        next(error);
    }
};

const getAll = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { type } = bannerValidation.listQuery.parse(req.query);
        const result = await bannerService.getAll(type);
        res.status(200).json({ success: true, message: "Retrieved successfully", data: result });
    } catch (error) {
        next(error);
    }
};

const create = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const result = await bannerService.create(req.body, req.file);
        res.status(201).json({ success: true, message: "Banner created successfully", data: result });
    } catch (error) {
        next(error);
    }
};

const update = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { id } = bannerValidation.idParam.parse(req.params);
        const result = await bannerService.update(id, req.body, req.file);
        res.status(200).json({ success: true, message: "Banner updated successfully", data: result });
    } catch (error) {
        next(error);
    }
};

const setSide = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { id } = bannerValidation.idParam.parse(req.params);
        const result = await bannerService.setSide(id);
        res.status(200).json({ success: true, message: "Now showing beside the slider", data: result });
    } catch (error) {
        next(error);
    }
};

const reorder = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const result = await bannerService.reorder(req.body.ids);
        res.status(200).json({ success: true, message: "Order updated", data: result });
    } catch (error) {
        next(error);
    }
};

const remove = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { id } = bannerValidation.idParam.parse(req.params);
        const result = await bannerService.remove(id);
        res.status(200).json({ success: true, message: "Banner deleted successfully", data: result });
    } catch (error) {
        next(error);
    }
};

export const bannerController = { getHome, getAll, create, update, setSide, reorder, remove };
