import { NextFunction, Request, Response } from "express";
import { categoryService } from "./category.services";
import { categoryValidation } from "./category.validation";

const getTree = async (_req: Request, res: Response, next: NextFunction) => {
    try {
        const result = await categoryService.getTree();
        res.status(200).json({ success: true, message: "Retrieved successfully", data: result });
    } catch (error) {
        next(error);
    }
};

const getHeaderMenu = async (_req: Request, res: Response, next: NextFunction) => {
    try {
        const result = await categoryService.getHeaderMenu();
        res.status(200).json({ success: true, message: "Retrieved successfully", data: result });
    } catch (error) {
        next(error);
    }
};

const getFeatured = async (_req: Request, res: Response, next: NextFunction) => {
    try {
        const result = await categoryService.getFeatured();
        res.status(200).json({ success: true, message: "Retrieved successfully", data: result });
    } catch (error) {
        next(error);
    }
};

const getBySlug = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { slug } = categoryValidation.slugParam.parse(req.params);
        const result = await categoryService.getBySlug(slug);
        res.status(200).json({ success: true, message: "Retrieved successfully", data: result });
    } catch (error) {
        next(error);
    }
};

const search = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { q, limit } = categoryValidation.searchQuery.parse(req.query);
        const result = await categoryService.search(q, limit);
        res.status(200).json({ success: true, message: "Retrieved successfully", data: result });
    } catch (error) {
        next(error);
    }
};

const getAllForAdmin = async (_req: Request, res: Response, next: NextFunction) => {
    try {
        const result = await categoryService.getAllForAdmin();
        res.status(200).json({ success: true, message: "Retrieved successfully", data: result });
    } catch (error) {
        next(error);
    }
};

const create = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const result = await categoryService.create(req.body, req.file);
        res.status(201).json({ success: true, message: "Category created successfully", data: result });
    } catch (error) {
        next(error);
    }
};

const update = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const result = await categoryService.update(String(req.params.id), req.body, req.file);
        res.status(200).json({ success: true, message: "Category updated successfully", data: result });
    } catch (error) {
        next(error);
    }
};

const remove = async (req: Request, res: Response, next: NextFunction) => {
    try {
        await categoryService.remove(String(req.params.id));
        res.status(200).json({ success: true, message: "Category deleted successfully", data: null });
    } catch (error) {
        next(error);
    }
};

export const categoryController = { getTree, getHeaderMenu, getFeatured, getBySlug, search, getAllForAdmin, create, update, remove };
