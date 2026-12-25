import { NextFunction, Request, Response } from "express";
import { customerService } from "./customer.services";
import { cookieHelper } from "../../utils/cookies";

const getDashboard = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const result = await customerService.getDashboard(req.user!.userId);
        res.status(200).json({ success: true, message: "Retrieved successfully", data: result });
    } catch (error) {
        next(error);
    }
};

const getMyOrders = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const result = await customerService.getMyOrders(req.user!.userId, req.query);
        res.status(200).json({ success: true, message: "Retrieved successfully", data: result });
    } catch (error) {
        next(error);
    }
};

const getMyWishlist = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const result = await customerService.getMyWishlist(req.user!.userId, req.query);
        res.status(200).json({ success: true, message: "Retrieved successfully", data: result });
    } catch (error) {
        next(error);
    }
};

const removeFromWishlist = async (req: Request, res: Response, next: NextFunction) => {
    try {
        await customerService.removeFromWishlist(req.user!.userId, String(req.params.productId));
        res.status(200).json({ success: true, message: "Removed from wishlist", data: null });
    } catch (error) {
        next(error);
    }
};

const updateProfile = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const result = await customerService.updateProfile(req.user!.userId, req.body);
        res.status(200).json({ success: true, message: "Profile updated successfully", data: result });
    } catch (error) {
        next(error);
    }
};

const changePassword = async (req: Request, res: Response, next: NextFunction) => {
    try {
        await customerService.changePassword(req.user!.userId, req.user!.sessionId, req.body);
        res.status(200).json({ success: true, message: "Password changed successfully", data: null });
    } catch (error) {
        next(error);
    }
};

const deleteAccount = async (req: Request, res: Response, next: NextFunction) => {
    try {
        await customerService.deleteAccount(req.user!.userId, req.body);
        cookieHelper.clearAuthCookies(res);
        res.status(200).json({ success: true, message: "Your account has been deleted", data: null });
    } catch (error) {
        next(error);
    }
};

export const customerController = {
    getDashboard,
    getMyOrders,
    getMyWishlist,
    removeFromWishlist,
    updateProfile,
    changePassword,
    deleteAccount,
};
