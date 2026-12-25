import { prisma } from "../../shared/prisma";

// আগে থেকে থাকলেও সফল ধরি (duplicate error দেখাই না)
const subscribe = async (email: string) => {
    await prisma.newsletterSubscriber.upsert({ where: { email }, update: {}, create: { email } });
    return null;
};

export const newsletterService = { subscribe };
