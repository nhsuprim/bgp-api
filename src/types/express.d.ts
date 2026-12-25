import { Role } from "@prisma/client";

declare global {
    namespace Express {
        interface Request {
            // sessionId = এই device-এর login (Session)
            user?: { userId: string; role: Role; sessionId: string };
        }
    }
}

export {};
