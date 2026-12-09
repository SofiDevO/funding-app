import { Hono } from "hono";
import { env } from "cloudflare:workers";
import type { AppEnv } from "@/types/env";
import { CreateCheckout } from "@/application/use-cases/donations/create-checkout";
import { D1GoalRepository } from "@/infrastructure/database/goal.repository";
import { donationCheckoutSchema } from "../schemas/donation-schema";
import { NotFoundError } from "../errors/http-error";
import { parseBody } from "../middleware/validate";
import { StripeProvider } from "@/infrastructure/payments/stripe-provider";
import { D1AuthRepository } from "@/infrastructure/database/auth.repository";
import { optionalAuth } from "@/api/middleware/auth";
import { UnauthorizedError } from "@/api/errors/http-error";

const donations = new Hono<AppEnv>();

donations.post("/checkout", optionalAuth, async (c) => {
  const body = await parseBody(c, donationCheckoutSchema);
  const sessionUser = c.get("optionalUser");
  const donor = sessionUser?.role === "donor"
    ? await new D1AuthRepository(c.get("db")).findById(sessionUser.id)
    : null;
  if (sessionUser?.role === "donor" && !donor) {
    throw new UnauthorizedError("La cuenta de donante ya no existe");
  }

  const checkout = await new CreateCheckout(
    new D1GoalRepository(c.get("db")),
    new StripeProvider({
      secretKey: env.STRIPE_SECRET_KEY,
      webhookSecret: env.STRIPE_WEBHOOK_SECRET,
      productId: env.STRIPE_PRODUCT_ID,
    }),
  ).execute({
    ...body,
    // The account identity comes from the verified session and D1, never the request body.
    username: donor?.username,
    userEmail: donor?.email,
    donorId: donor?.id,
    // The browser sends `Origin`; fall back to the request URL when the call
    // comes from a non-browser client. Stripe requires an absolute URL.
    origin: c.req.header("origin") ?? new URL(c.req.url).origin,
  });

  if (!checkout) throw new NotFoundError("Meta no encontrada");

  return c.json({ url: checkout.url });
});

export default donations;
