import { ErrorRequestHandler, RequestHandler } from "express";
import { ZodError } from "zod";
import { Prisma } from "@prisma/client";
import { JsonWebTokenError } from "jsonwebtoken";
import { MulterError } from "multer";
import { ApiError } from "../helpers/ApiError";
import { env } from "../config/env";

export const notFound: RequestHandler = (req, res) => {
    res.status(404).json({ success: false, message: `Route not found: ${req.originalUrl}`, data: null });
};

export const globalErrorHandle: ErrorRequestHandler = (err, _req, res, _next) => {
    let statusCode = 500;
    let message = "Something went wrong";
    let data: unknown = null;

    if (err instanceof ApiError) {
        statusCode = err.statusCode;
        message = err.message;
        data = err.data;
    } else if (err instanceof ZodError) {
        statusCode = 400;
        message = err.issues[0]?.message ?? "Validation failed";
        data = err.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
    } else if (err instanceof Prisma.PrismaClientKnownRequestError) {
        if (err.code === "P2002") {
            statusCode = 409;
            message = "Already exists";
        } else if (err.code === "P2025") {
            statusCode = 404;
            message = "Not found";
        } else if (err.code === "P2023") {
            // সাধারণত route-ক্রমের সমস্যা (/:id নির্দিষ্ট path-এর উপরে)
            statusCode = 400;
            message = "Invalid id";
        }
    } else if (err instanceof MulterError) {
        statusCode = 400;
        message = err.code === "LIMIT_FILE_SIZE" ? "File is too large" : err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE" ? "Too many files" : err.message;
    } else if (err instanceof JsonWebTokenError) {
        statusCode = 401;
        message = "Session expired";
    } else if (err?.type === "entity.parse.failed") {
        statusCode = 400;
        message = "Invalid JSON body";
    }

    if (statusCode >= 500) console.error(err);

    res.status(statusCode).json({
        success: false,
        message,
        data: env.isProd || statusCode < 500 ? data : { stack: err?.stack },
    });
};
