import { NextFunction, Request, Response } from "express";
import { pageService } from "./page.services";
import { pageValidation } from "./page.validation";

const send = (res: Response, status: number, message: string, data: unknown) => res.status(status).json({ success: true, message, data });

const getAll = async (_req: Request, res: Response, next: NextFunction) => {
    try {
        send(res, 200, "Retrieved successfully", await pageService.getAll());
    } catch (error) {
        next(error);
    }
};

const getPublicList = async (_req: Request, res: Response, next: NextFunction) => {
    try {
        send(res, 200, "Retrieved successfully", await pageService.getPublicList());
    } catch (error) {
        next(error);
    }
};

const getById = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { id } = pageValidation.idParam.parse(req.params);
        send(res, 200, "Retrieved successfully", await pageService.getById(id));
    } catch (error) {
        next(error);
    }
};

const getBySlug = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { slug } = pageValidation.slugParam.parse(req.params);
        send(res, 200, "Retrieved successfully", await pageService.getBySlug(slug));
    } catch (error) {
        next(error);
    }
};

const getPublishedSlugs = async (_req: Request, res: Response, next: NextFunction) => {
    try {
        send(res, 200, "Retrieved successfully", await pageService.getPublishedSlugs());
    } catch (error) {
        next(error);
    }
};

const create = async (req: Request, res: Response, next: NextFunction) => {
    try {
        send(res, 201, "Page created successfully", await pageService.create(req.body));
    } catch (error) {
        next(error);
    }
};

const update = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { id } = pageValidation.idParam.parse(req.params);
        send(res, 200, "Page saved successfully", await pageService.update(id, req.body));
    } catch (error) {
        next(error);
    }
};

const remove = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { id } = pageValidation.idParam.parse(req.params);
        send(res, 200, "Page deleted successfully", await pageService.remove(id));
    } catch (error) {
        next(error);
    }
};

export const pageController = { getPublicList, getAll, getById, getBySlug, getPublishedSlugs, create, update, remove };
