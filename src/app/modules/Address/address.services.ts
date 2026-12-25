import { prisma } from "../../shared/prisma";
import { ApiError } from "../../helpers/ApiError";
import { AddressCreateInput, AddressUpdateInput } from "./address.validation";

const MAX_ADDRESSES = 10;

const ensureOwner = async (userId: string, id: string) => {
    const address = await prisma.address.findFirst({ where: { id, userId }, select: { id: true, isDefault: true } });
    if (!address) throw new ApiError(404, "Address not found");
    return address;
};

const getAll = (userId: string) =>
    prisma.address.findMany({
        where: { userId },
        orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
        take: MAX_ADDRESSES,
    });

const create = async (userId: string, payload: AddressCreateInput) => {
    const count = await prisma.address.count({ where: { userId } });
    if (count >= MAX_ADDRESSES) throw new ApiError(400, `You can save up to ${MAX_ADDRESSES} addresses`);

    // প্রথম ঠিকানা সবসময় default
    const isDefault = count === 0 || Boolean(payload.isDefault);
    if (isDefault && count > 0) await prisma.address.updateMany({ where: { userId }, data: { isDefault: false } });

    return prisma.address.create({ data: { ...payload, userId, isDefault } });
};

const update = async (userId: string, id: string, payload: AddressUpdateInput) => {
    await ensureOwner(userId, id);
    if (payload.isDefault) await prisma.address.updateMany({ where: { userId }, data: { isDefault: false } });
    return prisma.address.update({ where: { id }, data: payload });
};

const setDefault = async (userId: string, id: string) => {
    await ensureOwner(userId, id);
    await prisma.address.updateMany({ where: { userId }, data: { isDefault: false } });
    return prisma.address.update({ where: { id }, data: { isDefault: true } });
};

const remove = async (userId: string, id: string) => {
    const address = await ensureOwner(userId, id);
    await prisma.address.delete({ where: { id } });

    // default মুছলে সবচেয়ে নতুনটাকে default করো
    if (address.isDefault) {
        const next = await prisma.address.findFirst({ where: { userId }, orderBy: { createdAt: "desc" }, select: { id: true } });
        if (next) await prisma.address.update({ where: { id: next.id }, data: { isDefault: true } });
    }
    return null;
};

export const addressService = { getAll, create, update, setDefault, remove };
