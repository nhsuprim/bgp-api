import { z } from "zod";

const event = z.object({
    type: z.enum(["view", "add_to_cart"], { error: "Invalid event" }),
    productId: z.string().regex(/^[a-f\d]{24}$/i, "Invalid id"),
});

export const analyticsValidation = { event };
export type AnalyticsEvent = z.infer<typeof event>;
