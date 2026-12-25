import { NextFunction, Request, Response } from "express";
import { settingsService } from "./settings.services";
import { settingsValidation } from "./settings.validation";

const get = async (_req: Request, res: Response, next: NextFunction) => {
    try {
        const result = await settingsService.get();
        res.status(200).json({ success: true, message: "Retrieved successfully", data: result });
    } catch (error) {
        next(error);
    }
};

const update = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const files = (req.files ?? {}) as Record<string, Express.Multer.File[]>;
        const result = await settingsService.update(req.body, files);
        res.status(200).json({ success: true, message: "Settings updated successfully", data: result });
    } catch (error) {
        next(error);
    }
};

const removeImage = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { field } = settingsValidation.imageParam.parse(req.params);
        const result = await settingsService.removeImage(field);
        res.status(200).json({ success: true, message: "Image deleted successfully", data: result });
    } catch (error) {
        next(error);
    }
};

export const settingsController = { get, update, removeImage };
