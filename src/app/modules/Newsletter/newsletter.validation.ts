import { z } from "zod";

const subscribe = z.object({
    email: z.string({ error: "Email is required" }).trim().toLowerCase().pipe(z.email("Enter a valid email")),
});

export const newsletterValidation = { subscribe };
