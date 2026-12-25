import { NextFunction, Request, Response } from "express";
import { ZodType } from "zod";
import { ApiError } from "../helpers/ApiError";

// Multipart: `data` field-এ JSON string, ফাইল আলাদা field-এ
export const parseMultipart = (schema: ZodType) => (req: Request, _res: Response, next: NextFunction) => {
    try {
        const raw = req.body?.data;
        if (typeof raw !== "string") throw new ApiError(400, "Missing data field");
        req.body = schema.parse(JSON.parse(raw));
        next();
    } catch (error) {
        next(error instanceof SyntaxError ? new ApiError(400, "Invalid JSON in data field") : error);
    }
};
