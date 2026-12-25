import { Response } from "express";

export type ApiResponseBody<T> = {
    success: boolean;
    message: string;
    data: T;
};

export const sendResponse = <T>(res: Response, statusCode: number, message: string, data: T) => {
    const body: ApiResponseBody<T> = { success: statusCode < 400, message, data };
    res.status(statusCode).json(body);
};
