import { NextFunction, Request, Response } from "express";
import { productPageService } from "./productPage.services";

const getPublic = async (_req: Request, res: Response, next: NextFunction) => {
    try {
        const result = await productPageService.getPublic();
        res.status(200).json({ success: true, message: "Retrieved successfully", data: result });
    } catch (error) {
        next(error);
    }
};

const getForAdmin = async (_req: Request, res: Response, next: NextFunction) => {
    try {
        const result = await productPageService.getForAdmin();
        res.status(200).json({ success: true, message: "Retrieved successfully", data: result });
    } catch (error) {
        next(error);
    }
};

const update = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const result = await productPageService.update(req.body);
        res.status(200).json({ success: true, message: "Product page settings saved", data: result });
    } catch (error) {
        next(error);
    }
};

export const productPageController = { getPublic, getForAdmin, update };
