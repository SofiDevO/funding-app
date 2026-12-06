import {z} from "zod";

export const donationCheckoutSchema = z.object({
    goalId: z.uuid(),
    amount: z.number().min(1),
    coverFees: z.boolean().optional().default(false),
});


export const thankYouQuerySchema = z.object({
  order_id: z.string().min(1),
  email: z.email(),
  // Rama de tips pendiente en el modulo de Tips (ver [[Tips Feature]]); la
  // pantalla unifica ambas ramas con este parametro.
  type: z.enum(["donation", "tip"]).optional().default("donation"),
});


export const thankYouMessageSchema = z.object({
  order_id: z.string().min(1),
  email: z.email(),
  message: z.string().min(1).max(500),
  type: z.enum(["donation", "tip"]).optional().default("donation"),
});