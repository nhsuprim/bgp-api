import { Router } from "express";
import rateLimit from "express-rate-limit";
import { authenticate, optionalAuth } from "../../middlewares/authenticate";
import { authorize } from "../../middlewares/authorize";
import { validateRequest } from "../../middlewares/validateRequest";
import { parseMultipart } from "../../middlewares/parseMultipart";
import { upload } from "../../helpers/fileUploaders";
import { contentController as c } from "./content.controllers";
import { contentValidation as v } from "./content.validation";

const limit = (max: number, message: string) =>
    rateLimit({ windowMs: 60 * 60 * 1000, limit: max, standardHeaders: "draft-8", legacyHeaders: false, message: { success: false, message, data: null } });

const admin = [authenticate, authorize("CONTENT_MANAGE")];

// /content: সব page-এর লেখা আর on/off
const content = Router();
content.get("/settings", c.getSettings);
content.patch("/settings", ...admin, validateRequest(v.settingsUpdate), c.updateSettings);

// /support: contact form
const support = Router();
support.post("/messages", limit(10, "Too many messages. Please try again later"), optionalAuth, validateRequest(v.contactCreate), c.sendMessage);
support.get("/messages", authenticate, authorize("CONTACT_MANAGE"), c.listMessages);
support.patch("/messages/:id", authenticate, authorize("CONTACT_MANAGE"), validateRequest(v.contactStatus), c.setMessageStatus);
support.delete("/messages/:id", authenticate, authorize("CONTACT_MANAGE"), c.removeMessage);

// /works: Our Recent Work
const works = Router();
works.get("/", c.getWorks);
works.get("/admin", ...admin, c.getAllWorks);
// Video gallery (/:id-এর আগে থাকতে হবে)
works.get("/videos", c.getVideos);
works.get("/videos/admin", ...admin, c.getAllVideos);
works.post("/videos", ...admin, upload.single("thumbnail"), parseMultipart(v.videoCreate), c.createVideo);
works.patch("/videos/reorder", ...admin, validateRequest(v.reorder), c.reorderVideos);
works.patch("/videos/:id", ...admin, upload.single("thumbnail"), parseMultipart(v.videoUpdate), c.updateVideo);
works.delete("/videos/:id", ...admin, c.removeVideo);
works.post("/", ...admin, upload.array("images", 20), parseMultipart(v.workCreate), c.createWork);
works.patch("/reorder", ...admin, validateRequest(v.reorder), c.reorderWorks);
works.patch("/:id", ...admin, upload.array("images", 20), parseMultipart(v.workUpdate), c.updateWork);
works.delete("/:id", ...admin, c.removeWork);

// /clients: Our Clients
const clients = Router();
clients.get("/", c.getClients);
clients.get("/admin", ...admin, c.getAllClients);
clients.post("/", ...admin, upload.single("logo"), parseMultipart(v.clientCreate), c.createClient);
clients.patch("/reorder", ...admin, validateRequest(v.reorder), c.reorderClients);
clients.patch("/:id", ...admin, upload.single("logo"), parseMultipart(v.clientUpdate), c.updateClient);
clients.delete("/:id", ...admin, c.removeClient);

// /blog
const blog = Router();
blog.get("/", c.listPosts);
blog.get("/categories", c.blogCategories);
blog.get("/notices", c.notices);
blog.get("/latest", c.latestPosts);
blog.get("/slugs", c.postSlugs);
blog.get("/slug/:slug", c.getPost);
blog.post("/slug/:slug/recommend", limit(30, "Too many tries. Please try again later"), c.recommend);

blog.get("/admin/posts", ...admin, c.adminPosts);
blog.get("/admin/posts/:id", ...admin, c.adminPost);
blog.post("/admin/posts", ...admin, upload.single("cover"), parseMultipart(v.postCreate), c.createPost);
blog.patch("/admin/posts/:id", ...admin, upload.single("cover"), parseMultipart(v.postUpdate), c.updatePost);
blog.delete("/admin/posts/:id", ...admin, c.removePost);

blog.get("/admin/categories", ...admin, c.adminCategories);
blog.post("/admin/categories", ...admin, validateRequest(v.blogCategory), c.createCategory);
blog.patch("/admin/categories/:id", ...admin, validateRequest(v.blogCategory), c.updateCategory);
blog.delete("/admin/categories/:id", ...admin, c.removeCategory);

blog.get("/admin/notices", ...admin, c.adminNotices);
blog.post("/admin/notices", ...admin, validateRequest(v.notice), c.createNotice);
blog.patch("/admin/notices/:id", ...admin, validateRequest(v.noticeUpdate), c.updateNotice);
blog.delete("/admin/notices/:id", ...admin, c.removeNotice);

export const contentRoutes = content;
export const supportRoutes = support;
export const workRoutes = works;
export const clientRoutes = clients;
export const blogRoutes = blog;
