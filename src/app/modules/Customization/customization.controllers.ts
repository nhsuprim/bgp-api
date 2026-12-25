import { NextFunction, Request, Response } from "express";
import { customizationService } from "./customization.services";

const uploadImages = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const files = Array.isArray(req.files) ? req.files : [];
        const result = await customizationService.uploadImages(files);
        res.status(201).json({ success: true, message: "Images uploaded", data: result });
    } catch (error) {
        next(error);
    }
};

export const customizationController = { uploadImages };
