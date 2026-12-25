import { NextFunction, Request, Response } from "express";
import { staffService } from "./staff.services";
import { staffValidation } from "./staff.validation";
import { audit } from "../../middlewares/sensitive";

type Handler = (req: Request) => Promise<{ status?: number; message: string; data: unknown }>;

const handle = (fn: Handler) => async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { status = 200, message, data } = await fn(req);
        res.status(status).json({ success: true, message, data });
    } catch (error) {
        next(error);
    }
};

const id = (req: Request) => staffValidation.idParam.parse(req.params).id;

const getRoles = handle(async () => ({ message: "Retrieved successfully", data: await staffService.getRoles() }));

const createRole = handle(async (req) => {
    const data = await staffService.createRole(req.body);
    await audit(req, "staff.role.create", [data.name]);
    return { status: 201, message: "Role created", data };
});

const updateRole = handle(async (req) => {
    const data = await staffService.updateRole(id(req), req.body);
    await audit(req, "staff.role.update", [data.name]);
    return { message: "Role updated", data };
});

const removeRole = handle(async (req) => {
    const data = await staffService.removeRole(id(req));
    await audit(req, "staff.role.delete", [id(req)]);
    return { message: "Role deleted", data };
});

const getStaff = handle(async () => ({ message: "Retrieved successfully", data: await staffService.getStaff() }));

const createStaff = handle(async (req) => {
    const data = await staffService.createStaff(req.body);
    await audit(req, "staff.create", [data.email]);
    return { status: 201, message: "Staff account created", data };
});

const updateStaff = handle(async (req) => {
    const data = await staffService.updateStaff(id(req), req.body);
    await audit(req, "staff.update", [data.email, ...Object.keys(req.body)]);
    return { message: "Staff updated", data };
});

const setPassword = handle(async (req) => {
    const data = await staffService.setPassword(id(req), req.body.password);
    await audit(req, "staff.password", [id(req)]);
    return { message: "Password changed. The staff must login again", data };
});

const removeStaff = handle(async (req) => {
    const data = await staffService.removeStaff(id(req));
    await audit(req, "staff.delete", [id(req)]);
    return { message: "Staff removed", data };
});

export const staffController = { getRoles, createRole, updateRole, removeRole, getStaff, createStaff, updateStaff, setPassword, removeStaff };
