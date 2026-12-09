import {z} from "zod";
import { MIN_DONATION_AMOUNT_MXN } from "@/consts";

export const donationCheckoutSchema = z.object({
    goalId: z.uuid(),
    // Stripe Mexico requires a minimum charge of MXN 10.00.
    amount: z.number().min(MIN_DONATION_AMOUNT_MXN, "El monto mínimo es $10 MXN"),
    coverFees: z.boolean().optional().default(false),
});


export const thankYouQuerySchema = z.object({
  // Stripe redirects with the Checkout Session id (`cs_...`). It is the same
  // value stored in `donations.payment_id` and doubles as an unguessable
  // bearer token for the thank-you page and the message form.
  session_id: z.string().min(1),
  // Distinguishes donation and Tip checkouts on the shared thank-you screen.
  type: z.enum(["donation", "tip"]).optional().default("donation"),
});


export const thankYouMessageSchema = z.object({
  session_id: z.string().min(1),
  message: z.string().trim().min(1).max(500),
  type: z.enum(["donation", "tip"]).optional().default("donation"),
  destination: z.enum(["wall", "stream"]).optional().default("wall"),
});
