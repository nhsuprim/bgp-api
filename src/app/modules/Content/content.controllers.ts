import { NextFunction, Request, Response } from "express";
import { contentSettings } from "./content.settings";
import { supportService } from "./support.services";
import { workService } from "./work.services";
import { videoService } from "./video.services";
import { clientService } from "./client.services";
import { blogService } from "./blog.services";
import { contentValidation as v } from "./content.validation";

type Handler = (req: Request) => Promise<{ status?: number; message?: string; data: unknown }>;

const handle = (fn: Handler) => async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { status = 200, message = "Retrieved successfully", data } = await fn(req);
        res.status(status).json({ success: true, message, data });
    } catch (error) {
        next(error);
    }
};

const id = (req: Request) => v.idParam.parse(req.params).id;
const slug = (req: Request) => v.slugParam.parse(req.params).slug;
const files = (req: Request) => (Array.isArray(req.files) ? req.files : []);

export const contentController = {
    // Settings
    getSettings: handle(async () => ({ data: await contentSettings.get() })),
    updateSettings: handle(async (req) => ({ message: "Saved successfully", data: await contentSettings.update(req.body) })),

    // Support messages
    sendMessage: handle(async (req) => ({
        status: 201,
        message: "Thank you! We received your message and will contact you soon",
        data: await supportService.create(req.body, req.user?.userId ?? null, req.ip ?? null),
    })),
    listMessages: handle(async (req) => ({ data: await supportService.list(v.contactQuery.parse(req.query)) })),
    setMessageStatus: handle(async (req) => ({ message: "Updated", data: await supportService.setStatus(id(req), req.body.status) })),
    removeMessage: handle(async (req) => ({ message: "Message deleted", data: await supportService.remove(id(req)) })),

    // Recent work
    getWorks: handle(async () => ({ data: await workService.getPublic() })),
    getAllWorks: handle(async () => ({ data: await workService.getAll() })),
    createWork: handle(async (req) => ({ status: 201, message: "Work added", data: await workService.create(req.body, files(req)) })),
    updateWork: handle(async (req) => ({ message: "Work saved", data: await workService.update(id(req), req.body, files(req)) })),
    reorderWorks: handle(async (req) => ({ message: "Order saved", data: await workService.reorder(req.body.ids) })),
    removeWork: handle(async (req) => ({ message: "Work deleted", data: await workService.remove(id(req)) })),

    // Recent work: video gallery
    getVideos: handle(async () => ({ data: await videoService.getPublic() })),
    getAllVideos: handle(async () => ({ data: await videoService.getAll() })),
    createVideo: handle(async (req) => ({ status: 201, message: "Video added", data: await videoService.create(req.body, req.file) })),
    updateVideo: handle(async (req) => ({ message: "Video saved", data: await videoService.update(id(req), req.body, req.file) })),
    reorderVideos: handle(async (req) => ({ message: "Order saved", data: await videoService.reorder(req.body.ids) })),
    removeVideo: handle(async (req) => ({ message: "Video deleted", data: await videoService.remove(id(req)) })),

    // Clients
    getClients: handle(async () => ({ data: await clientService.getPublic() })),
    getAllClients: handle(async () => ({ data: await clientService.getAll() })),
    createClient: handle(async (req) => ({ status: 201, message: "Client added", data: await clientService.create(req.body, req.file) })),
    updateClient: handle(async (req) => ({ message: "Client saved", data: await clientService.update(id(req), req.body, req.file) })),
    reorderClients: handle(async (req) => ({ message: "Order saved", data: await clientService.reorder(req.body.ids) })),
    removeClient: handle(async (req) => ({ message: "Client deleted", data: await clientService.remove(id(req)) })),

    // Blog public
    listPosts: handle(async (req) => ({ data: await blogService.list(v.blogListQuery.parse(req.query)) })),
    blogCategories: handle(async () => ({ data: await blogService.publicCategories() })),
    notices: handle(async () => ({ data: await blogService.notices() })),
    latestPosts: handle(async () => ({ data: await blogService.latest() })),
    postSlugs: handle(async () => ({ data: await blogService.slugs() })),
    getPost: handle(async (req) => ({ data: await blogService.getBySlug(slug(req)) })),
    recommend: handle(async (req) => ({ message: "Thanks for recommending", data: await blogService.recommend(slug(req)) })),

    // Blog admin
    adminPosts: handle(async (req) => ({ data: await blogService.adminList(v.adminPostQuery.parse(req.query)) })),
    adminPost: handle(async (req) => ({ data: await blogService.adminGet(id(req)) })),
    createPost: handle(async (req) => ({ status: 201, message: "Post created", data: await blogService.create(req.body, req.file) })),
    updatePost: handle(async (req) => ({ message: "Post saved", data: await blogService.update(id(req), req.body, req.file) })),
    removePost: handle(async (req) => ({ message: "Post deleted", data: await blogService.remove(id(req)) })),
    adminCategories: handle(async () => ({ data: await blogService.adminCategories() })),
    createCategory: handle(async (req) => ({ status: 201, message: "Category added", data: await blogService.saveCategory(null, req.body) })),
    updateCategory: handle(async (req) => ({ message: "Category saved", data: await blogService.saveCategory(id(req), req.body) })),
    removeCategory: handle(async (req) => ({ message: "Category deleted", data: await blogService.removeCategory(id(req)) })),
    adminNotices: handle(async () => ({ data: await blogService.adminNotices() })),
    createNotice: handle(async (req) => ({ status: 201, message: "Notice added", data: await blogService.saveNotice(null, req.body) })),
    updateNotice: handle(async (req) => ({ message: "Notice saved", data: await blogService.saveNotice(id(req), req.body) })),
    removeNotice: handle(async (req) => ({ message: "Notice deleted", data: await blogService.removeNotice(id(req)) })),
};
