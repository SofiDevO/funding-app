import { Hono } from "hono";
import { env } from "cloudflare:workers";

import type { AppEnv } from "@/types/env";
import { CreateCheckout } from "@/application/use-cases/donations/create-checkout";
import { D1GoalRepository } from "@/infrastructure/database/goal.repository";
import { LemonSqueezyProvider } from "@/infrastructure/payments/lemon-squeezy-provider";
import { donationCheckoutSchema } from "../schemas/donation-schema";
import { NotFoundError } from "../errors/http-error";
import { parseBody } from "../middleware/validate";

const donations = new Hono<AppEnv>();

donations.post("/checkout", async (c) => {
  const body = await parseBody(c, donationCheckoutSchema);
  const checkout = await new CreateCheckout(
    new D1GoalRepository(c.get("db")),
    new LemonSqueezyProvider({
      apiKey: env.LEMONSQUEEZY_API_KEY,
      webhookSecret: env.LEMONSQUEEZY_WEBHOOK_SECRET,
      storeId: env.LEMONSQUEEZY_STORE_ID,
      variantId: env.LEMONSQUEEZY_VARIANT_ID,
    }),
  ).execute({
    ...body,
    origin: c.req.header("origin") ?? new URL(c.req.url).origin,
  });

  if (!checkout) throw new NotFoundError("Meta no encontrada");

  return c.json({ url: checkout.url });
});

export default donations;
