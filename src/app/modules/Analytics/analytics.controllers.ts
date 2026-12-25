import { NextFunction, Request, Response } from "express";
import { analyticsService } from "./analytics.services";

const record = async (req: Request, res: Response, next: NextFunction) => {
    try {
        await analyticsService.record(req.body);
        res.status(202).json({ success: true, message: "Recorded", data: null });
    } catch (error) {
        next(error);
    }
};

export const analyticsController = { record };
