import { Prisma } from "@prisma/client";
import { prisma } from "../../shared/prisma";
import { ApiError } from "../../helpers/ApiError";
import { ContactCreateInput } from "./content.validation";

const create = async (payload: ContactCreateInput, userId: string | null, ip: string | null) => {
    // Bot: লুকানো field-এ কিছু লিখলে চুপচাপ বাদ (সফল দেখাই যাতে bot বুঝতে না পারে)
    if (payload.website) return null;
    // একই মানুষ ১০ মিনিটে একই লেখা বারবার পাঠালে একটাই রাখি
    const dup = await prisma.contactMessage.findFirst({
        where: { phone: payload.phone, message: payload.message, createdAt: { gte: new Date(Date.now() - 10 * 60 * 1000) } },
        select: { id: true },
    });
    if (dup) return null;
    await prisma.contactMessage.create({
        data: { name: payload.name, email: payload.email, phone: payload.phone, message: payload.message, userId, ip },
    });
    return null;
};

const list = async (query: { status?: "NEW" | "READ" | "REPLIED"; page: number; limit: number }) => {
    const where: Prisma.ContactMessageWhereInput = query.status ? { status: query.status } : {};
    const [items, total, unread] = await Promise.all([
        prisma.contactMessage.findMany({
            where,
            orderBy: { createdAt: "desc" },
            skip: (query.page - 1) * query.limit,
            take: query.limit,
            select: { id: true, name: true, email: true, phone: true, message: true, status: true, createdAt: true },
        }),
        prisma.contactMessage.count({ where }),
        prisma.contactMessage.count({ where: { status: "NEW" } }),
    ]);
    return { items, total, unread, page: query.page, limit: query.limit };
};

const setStatus = async (id: string, status: "NEW" | "READ" | "REPLIED") => {
    const found = await prisma.contactMessage.findUnique({ where: { id }, select: { id: true } });
    if (!found) throw new ApiError(404, "Message not found");
    return prisma.contactMessage.update({ where: { id }, data: { status }, select: { id: true, status: true } });
};

const remove = async (id: string) => {
    const found = await prisma.contactMessage.findUnique({ where: { id }, select: { id: true } });
    if (!found) throw new ApiError(404, "Message not found");
    await prisma.contactMessage.delete({ where: { id } });
    return null;
};

export const supportService = { create, list, setStatus, remove };
