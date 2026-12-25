import { NextFunction, Request, Response } from "express";
import { newsletterService } from "./newsletter.services";

const subscribe = async (req: Request, res: Response, next: NextFunction) => {
    try {
        await newsletterService.subscribe(req.body.email);
        res.status(200).json({ success: true, message: "Subscribed successfully", data: null });
    } catch (error) {
        next(error);
    }
};

export const newsletterController = { subscribe };
