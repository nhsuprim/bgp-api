import { NextFunction, Request, Response } from "express";
import { addressService } from "./address.services";

const getAll = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const result = await addressService.getAll(req.user!.userId);
        res.status(200).json({ success: true, message: "Retrieved successfully", data: result });
    } catch (error) {
        next(error);
    }
};

const create = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const result = await addressService.create(req.user!.userId, req.body);
        res.status(201).json({ success: true, message: "Address added successfully", data: result });
    } catch (error) {
        next(error);
    }
};

const update = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const result = await addressService.update(req.user!.userId, String(req.params.id), req.body);
        res.status(200).json({ success: true, message: "Address updated successfully", data: result });
    } catch (error) {
        next(error);
    }
};

const setDefault = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const result = await addressService.setDefault(req.user!.userId, String(req.params.id));
        res.status(200).json({ success: true, message: "Default address updated", data: result });
    } catch (error) {
        next(error);
    }
};

const remove = async (req: Request, res: Response, next: NextFunction) => {
    try {
        await addressService.remove(req.user!.userId, String(req.params.id));
        res.status(200).json({ success: true, message: "Address deleted successfully", data: null });
    } catch (error) {
        next(error);
    }
};

export const addressController = { getAll, create, update, setDefault, remove };
