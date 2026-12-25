import { NextFunction, Request, Response } from "express";
import { ZodType } from "zod";

// JSON body validate করে req.body-তে parsed মান বসায়।
// Multipart হলে: req.body = schema.parse(JSON.parse(req.body.data))
export const validateRequest = (schema: ZodType) => (req: Request, _res: Response, next: NextFunction) => {
    try {
        req.body = schema.parse(req.body ?? {});
        next();
    } catch (error) {
        next(error);
    }
};
