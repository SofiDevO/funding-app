import {z} from "zod";

export const donationCheckoutSchema = z.object({

    goalId: z.uuid(),
    amount: z.number().min(1),
    coverFees: z.boolean().optional().default(false),
});
