import { NextFunction, Request, Response } from "express";
import { productService } from "./product.services";
import { productValidation } from "./product.validation";

const files = (req: Request) => (Array.isArray(req.files) ? req.files : []);

const getList = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const query = productValidation.listQuery.parse(req.query);
        const result = await productService.getList(query);
        res.status(200).json({ success: true, message: "Retrieved successfully", data: result });
    } catch (error) {
        next(error);
    }
};

const getHomeSections = async (_req: Request, res: Response, next: NextFunction) => {
    try {
        const result = await productService.getHomeSections();
        res.status(200).json({ success: true, message: "Retrieved successfully", data: result });
    } catch (error) {
        next(error);
    }
};

// Meta Commerce Manager → Data source → Data feed → Scheduled feed-এ এই link দিন (দৈনিক fetch)
const getMetaFeed = async (_req: Request, res: Response, next: NextFunction) => {
    try {
        const body = await productService.getMetaFeed();
        res.setHeader("Content-Type", "application/xml; charset=utf-8");
        res.setHeader("Cache-Control", "public, max-age=900");
        res.status(200).send(body);
    } catch (error) {
        next(error);
    }
};

const getSlugs = async (_req: Request, res: Response, next: NextFunction) => {
    try {
        const result = await productService.getSlugs();
        res.status(200).json({ success: true, message: "Retrieved successfully", data: result });
    } catch (error) {
        next(error);
    }
};

const getBySlug = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { slug } = productValidation.slugParam.parse(req.params);
        const result = await productService.getBySlug(slug);
        res.status(200).json({ success: true, message: "Retrieved successfully", data: result });
    } catch (error) {
        next(error);
    }
};

const getRelated = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { slug } = productValidation.slugParam.parse(req.params);
        const result = await productService.getRelated(slug);
        res.status(200).json({ success: true, message: "Retrieved successfully", data: result });
    } catch (error) {
        next(error);
    }
};

const getAllForAdmin = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const query = productValidation.adminListQuery.parse(req.query);
        const result = await productService.getAllForAdmin(query);
        res.status(200).json({ success: true, message: "Retrieved successfully", data: result });
    } catch (error) {
        next(error);
    }
};

const getByIdForAdmin = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { id } = productValidation.idParam.parse(req.params);
        const result = await productService.getByIdForAdmin(id);
        res.status(200).json({ success: true, message: "Retrieved successfully", data: result });
    } catch (error) {
        next(error);
    }
};

const create = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const result = await productService.create(req.body, files(req));
        res.status(201).json({ success: true, message: "Product created successfully", data: result });
    } catch (error) {
        next(error);
    }
};

const update = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { id } = productValidation.idParam.parse(req.params);
        const result = await productService.update(id, req.body, files(req));
        res.status(200).json({ success: true, message: "Product updated successfully", data: result });
    } catch (error) {
        next(error);
    }
};

const setStatus = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { id } = productValidation.idParam.parse(req.params);
        const result = await productService.setStatus(id, req.body.status);
        res.status(200).json({ success: true, message: "Product status updated", data: result });
    } catch (error) {
        next(error);
    }
};

const remove = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { id } = productValidation.idParam.parse(req.params);
        const result = await productService.remove(id);
        res.status(200).json({ success: true, message: "Product deleted successfully", data: result });
    } catch (error) {
        next(error);
    }
};

export const productController = { getList, getHomeSections, getSlugs, getMetaFeed, getBySlug, getRelated, getAllForAdmin, getByIdForAdmin, create, update, setStatus, remove };
