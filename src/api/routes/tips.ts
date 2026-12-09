import { Hono } from "hono";

import type { AppEnv } from "@/types/env";
import { GetTips } from "@/application/use-cases/tips/get";
import { D1TipRepository } from "@/infrastructure/database/tip.repository";
import { CreateTipCheckout } from "@/application/use-cases/tips/create-checkout";
import { D1TipOrderRepository } from "@/infrastructure/database/tip-order.repository";
import { StripeProvider } from "@/infrastructure/payments/stripe-provider";
import { env } from "cloudflare:workers";
import { D1AuthRepository } from "@/infrastructure/database/auth.repository";
import { optionalAuth } from "@/api/middleware/auth";
import { NotFoundError, UnauthorizedError } from "@/api/errors/http-error";
import { parseBody } from "@/api/middleware/validate";
import { tipCheckoutSchema } from "@/api/schemas/tip-schema";

const tips = new Hono<AppEnv>();

tips.get("/", async (c) => {
  const list = await new GetTips(new D1TipRepository(c.get("db"))).execute();
  c.header("Cache-Control", "public, max-age=30");
  return c.json({ tips: list });
});

tips.post("/checkout", optionalAuth, async (c) => {
  const body = await parseBody(c, tipCheckoutSchema);
  const sessionUser = c.get("optionalUser");
  const donor = sessionUser?.role === "donor"
    ? await new D1AuthRepository(c.get("db")).findById(sessionUser.id)
    : null;

  if (sessionUser?.role === "donor" && !donor) {
    throw new UnauthorizedError("La cuenta de donante ya no existe");
  }

  const checkout = await new CreateTipCheckout(
    new D1TipRepository(c.get("db")),
    new D1TipOrderRepository(c.get("db")),
    new StripeProvider({
      secretKey: env.STRIPE_SECRET_KEY,
      webhookSecret: env.STRIPE_WEBHOOK_SECRET,
      productId: env.STRIPE_PRODUCT_ID,
    }),
  ).execute({
    ...body,
    userName: donor?.username,
    userEmail: donor?.email,
    donorId: donor?.id,
    origin: new URL(c.req.url).origin,
  });

  if (!checkout) throw new NotFoundError("Tip no encontrado o inactivo");

  c.header("Cache-Control", "no-store");
  return c.json({ url: checkout.url }, 201);
});

export default tips;
