import { prisma } from "../shared/prisma";

export const connectDB = async () => {
    await prisma.$connect();
    console.log("✅ MongoDB connected");
};

export const disconnectDB = async () => {
    await prisma.$disconnect();
};
