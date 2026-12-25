export class ApiError extends Error {
    statusCode: number;
    data: unknown;

    constructor(statusCode: number, message: string, data: unknown = null) {
        super(message);
        this.statusCode = statusCode;
        this.data = data;
        Error.captureStackTrace?.(this, this.constructor);
    }
}
