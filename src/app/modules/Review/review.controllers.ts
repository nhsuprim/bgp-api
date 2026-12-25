import { NextFunction, Request, Response } from "express";
import { reviewService } from "./review.services";
import { reviewValidation } from "./review.validation";

const getForProduct = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { productId } = reviewValidation.productParam.parse(req.params);
        const query = reviewValidation.publicListQuery.parse(req.query);
        const result = await reviewService.getForProduct(productId, query);
        res.status(200).json({ success: true, message: "Retrieved successfully", data: result });
    } catch (error) {
        next(error);
    }
};

const create = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const result = await reviewService.create(req.user!.userId, req.body);
        res.status(201).json({ success: true, message: "Thanks! Your review will appear after approval", data: result });
    } catch (error) {
        next(error);
    }
};

const getAllForAdmin = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const query = reviewValidation.adminListQuery.parse(req.query);
        const result = await reviewService.getAllForAdmin(query);
        res.status(200).json({ success: true, message: "Retrieved successfully", data: result });
    } catch (error) {
        next(error);
    }
};

const setApproved = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { id } = reviewValidation.idParam.parse(req.params);
        const result = await reviewService.setApproved(id, req.body.isApproved);
        res.status(200).json({ success: true, message: result.isApproved ? "Review approved" : "Review hidden", data: result });
    } catch (error) {
        next(error);
    }
};

const remove = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { id } = reviewValidation.idParam.parse(req.params);
        const result = await reviewService.remove(id);
        res.status(200).json({ success: true, message: "Review deleted successfully", data: result });
    } catch (error) {
        next(error);
    }
};

export const reviewController = { getForProduct, create, getAllForAdmin, setApproved, remove };
