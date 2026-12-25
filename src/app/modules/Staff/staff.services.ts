import bcrypt from "bcrypt";
import { Prisma } from "@prisma/client";
import { prisma } from "../../shared/prisma";
import { ApiError } from "../../helpers/ApiError";
import { STAFF_ASSIGNABLE } from "../../utils/permissions";
import { authSession } from "../../utils/authSession";
import { CreateStaffInput, RoleInput, UpdateStaffInput } from "./staff.validation";

const SALT_ROUNDS = 12;

const staffSelect = {
    id: true,
    name: true,
    email: true,
    phone: true,
    role: true,
    status: true,
    createdAt: true,
    staffRole: { select: { id: true, name: true } },
} satisfies Prisma.UserSelect;

const isDuplicate = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

// ---------- Roles ----------

const getRoles = async () => {
    const roles = await prisma.staffRole.findMany({
        orderBy: { createdAt: "asc" },
        include: { _count: { select: { users: { where: { status: { not: "DELETED" } } } } } },
    });
    return roles.map(({ _count, ...r }) => ({ ...r, permissions: STAFF_ASSIGNABLE.filter((k) => r.permissions.includes(k)), userCount: _count.users }));
};

const createRole = async (payload: RoleInput) => {
    try {
        return await prisma.staffRole.create({ data: { name: payload.name, description: payload.description ?? null, permissions: payload.permissions } });
    } catch (error) {
        if (isDuplicate(error)) throw new ApiError(409, "A role with this name already exists");
        throw error;
    }
};

const updateRole = async (id: string, payload: RoleInput) => {
    try {
        return await prisma.staffRole.update({ where: { id }, data: { name: payload.name, description: payload.description ?? null, permissions: payload.permissions } });
    } catch (error) {
        if (isDuplicate(error)) throw new ApiError(409, "A role with this name already exists");
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") throw new ApiError(404, "Role not found");
        throw error;
    }
};

const removeRole = async (id: string) => {
    const inUse = await prisma.user.count({ where: { staffRoleId: id, status: { not: "DELETED" } } });
    if (inUse) throw new ApiError(400, "This role is given to staff. Change their role first");
    // মুছে ফেলা staff-এর সাথে যোগ থাকলে সরিয়ে দাও
    await prisma.user.updateMany({ where: { staffRoleId: id }, data: { staffRoleId: null } });
    await prisma.staffRole.delete({ where: { id } }).catch(() => {
        throw new ApiError(404, "Role not found");
    });
    return null;
};

// ---------- Staff accounts ----------

const getStaff = () =>
    prisma.user.findMany({
        where: { role: { in: ["ADMIN", "STAFF"] }, status: { not: "DELETED" } },
        orderBy: [{ role: "asc" }, { createdAt: "asc" }],
        select: staffSelect,
    });

const assertRole = async (staffRoleId: string) => {
    if (!(await prisma.staffRole.findUnique({ where: { id: staffRoleId }, select: { id: true } }))) throw new ApiError(400, "Role not found");
};

const assertPhoneFree = async (phone: string | null | undefined, exceptId?: string) => {
    if (!phone) return;
    const owner = await prisma.user.findFirst({ where: { phone, status: { not: "DELETED" }, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } });
    if (owner) throw new ApiError(409, "This mobile number is already used by another account");
};

// শুধু STAFF বদলানো যায়; ADMIN account এখান থেকে ছোঁয়া যায় না
const findStaff = async (id: string) => {
    const user = await prisma.user.findUnique({ where: { id }, select: { id: true, role: true, status: true } });
    if (!user || user.status === "DELETED") throw new ApiError(404, "Staff not found");
    if (user.role !== "STAFF") throw new ApiError(400, "Only staff accounts can be changed here");
    return user;
};

const createStaff = async (payload: CreateStaffInput) => {
    await assertRole(payload.staffRoleId);
    const emailOwner = await prisma.user.findUnique({ where: { email: payload.email }, select: { id: true } });
    if (emailOwner) throw new ApiError(409, "This email is already used by another account");
    await assertPhoneFree(payload.phone);

    try {
        return await prisma.user.create({
            data: {
                name: payload.name,
                email: payload.email,
                phone: payload.phone ?? null,
                password: await bcrypt.hash(payload.password, SALT_ROUNDS),
                role: "STAFF",
                staffRoleId: payload.staffRoleId,
                isVerified: true,
            },
            select: staffSelect,
        });
    } catch (error) {
        if (isDuplicate(error)) throw new ApiError(409, "This email is already used by another account");
        throw error;
    }
};

const updateStaff = async (id: string, payload: UpdateStaffInput) => {
    await findStaff(id);
    if (payload.staffRoleId) await assertRole(payload.staffRoleId);
    await assertPhoneFree(payload.phone, id);

    const updated = await prisma.user.update({
        where: { id },
        data: {
            ...(payload.name !== undefined ? { name: payload.name } : {}),
            ...(payload.phone !== undefined ? { phone: payload.phone } : {}),
            ...(payload.staffRoleId ? { staffRoleId: payload.staffRoleId } : {}),
            ...(payload.status ? { status: payload.status } : {}),
            // বন্ধ করলে সব session বাতিল
            ...(payload.status === "BLOCKED" ? { tokenVersion: { increment: 1 } } : {}),
        },
        select: staffSelect,
    });
    // block করলে সব device থেকে সঙ্গে সঙ্গে logout
    if (payload.status === "BLOCKED") await authSession.revokeAll(id);
    return updated;
};

// Admin নতুন password দেয়; staff-এর পুরনো সব login বাতিল
const setPassword = async (id: string, password: string) => {
    await findStaff(id);
    await prisma.user.update({
        where: { id },
        data: { password: await bcrypt.hash(password, SALT_ROUNDS), tokenVersion: { increment: 1 } },
    });
    await authSession.revokeAll(id);
    return null;
};

// Soft delete (customer-এর মতো): email মুক্ত হয়, পুরনো log থাকে। সব login আর চেনা browser মোছে।
const removeStaff = async (id: string) => {
    await findStaff(id);
    await prisma.$transaction([
        prisma.otp.deleteMany({ where: { userId: id } }),
        prisma.session.deleteMany({ where: { userId: id } }),
        prisma.trustedDevice.deleteMany({ where: { userId: id } }),
        prisma.user.update({
            where: { id },
            data: {
                status: "DELETED",
                email: `deleted_${id}@deleted.local`,
                phone: null,
                googleId: null,
                password: null,
                staffRoleId: null,
                tokenVersion: { increment: 1 },
            },
        }),
    ]);
    return null;
};

export const staffService = { getRoles, createRole, updateRole, removeRole, getStaff, createStaff, updateStaff, setPassword, removeStaff };
