import { Hono } from "hono";
import { env } from "cloudflare:workers";
import type { AppEnv } from "@/types/env";
import { CreateCheckout } from "@/application/use-cases/donations/create-checkout";
import { D1GoalRepository } from "@/infrastructure/database/goal.repository";
import { donationCheckoutSchema } from "../schemas/donation-schema";
import { NotFoundError } from "../errors/http-error";
import { parseBody } from "../middleware/validate";
import { StripeProvider } from "@/infrastructure/payments/stripe-provider";

const donations = new Hono<AppEnv>();

donations.post("/checkout", async (c) => {
  const body = await parseBody(c, donationCheckoutSchema);
  const checkout = await new CreateCheckout(
    new D1GoalRepository(c.get("db")),
    new StripeProvider({
      secretKey: env.STRIPE_SECRET_KEY,
      webhookSecret: env.STRIPE_WEBHOOK_SECRET,
      productId: env.STRIPE_PRODUCT_ID,
    }),
  ).execute({
    ...body,
    // The browser sends `Origin`; fall back to the request URL when the call
    // comes from a non-browser client. Stripe requires an absolute URL.
    origin: c.req.header("origin") ?? new URL(c.req.url).origin,
  });

  if (!checkout) throw new NotFoundError("Meta no encontrada");

  return c.json({ url: checkout.url });
});

export default donations;
