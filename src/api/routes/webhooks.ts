// src/api/routes/webhooks.ts
// Sub-app Hono de webhooks de pago. Se monta en /api/webhooks desde
// src/fetch.ts, asi que el endpoint publico es:
//   POST https://funding.sofidev.top/api/webhooks/stripe
//
// Stripe es la fuente de verdad del pago: el redirect del navegador no es
// confiable (la pestana puede cerrarse antes de volver), pero el webhook si.
import { Hono } from "hono";
import { env } from "cloudflare:workers";

import type { AppEnv } from "@/types/env";
import { D1DonationRepository } from "@/infrastructure/database/donation.repository";
import { D1TipOrderRepository } from "@/infrastructure/database/tip-order.repository";
import { D1MessageTriggerRepository } from "@/infrastructure/database/message-trigger.repository";
import { StripeProvider } from "@/infrastructure/payments/stripe-provider";
import { UnauthorizedError } from "../errors/http-error";

const webhooks = new Hono<AppEnv>();

// ============================================
// POST /stripe
// Recibe los eventos firmados de Stripe. La firma viaja en el header
// `Stripe-Signature` (HMAC-SHA256 de `${timestamp}.${payload}`).
// ============================================
webhooks.post("/stripe", async (c) => {
  const signature = c.req.header("stripe-signature") ?? "";
  const body = await c.req.text();

  const verification = await new StripeProvider({
    secretKey: env.STRIPE_SECRET_KEY,
    webhookSecret: env.STRIPE_WEBHOOK_SECRET,
    productId: env.STRIPE_PRODUCT_ID,
  }).verifyWebhook(body, signature);

  // Firma ausente/invalida o timestamp fuera de la ventana de replay: 401.
  // Stripe reintenta y alerta en el Dashboard.
  if (!verification.valid) {
    throw new UnauthorizedError("Webhook no verificado");
  }

  // Evento autentico pero no accionable (otro tipo de evento, sesion sin
  // pagar, metadata incompleta): 200 para que Stripe no lo reintente.
  if (!verification.order) return c.json({ received: true });

  const order = verification.order;

  if (order.kind === "tip") {
    await new D1TipOrderRepository(c.get("db")).recordStripeResult(order);
    if (order.status === "completed") {
      await new D1MessageTriggerRepository(c.get("db")).grantForTipOrder(
        order.orderId,
        order.donorId,
      );
    }
    return c.json({ received: true, type: "tip", status: order.status });
  }

  // Acredita el neto intencional (`intendedAmount`) o el bruto cuando el
  // donante no cubrio las comisiones. `amount` guarda lo realmente cobrado.
  // `settle()` es idempotente: un retry del mismo `paymentId` no vuelve a
  // sumar a `goals.current_amount`.
  const donations = new D1DonationRepository(c.get("db"));
  const credited = await donations.settle({
    goalId: order.goalId,
    donorId: order.donorId,
    userName: order.userName,
    userEmail: order.userEmail,
    amount: order.amount,
    credited: order.intendedAmount ?? order.amount,
    paymentId: order.paymentId,
  });

  if (order.donorId) {
    const donation = await donations.findByPaymentID(order.paymentId);
    if (donation) {
      await new D1MessageTriggerRepository(c.get("db")).grantForDonation(
        donation.id,
        order.donorId,
      );
    }
  }

  // TODO(OBS): emitir el evento `donation` via WebSocket cuando exista el
  // modulo de broadcast ([[OBS WebSocket Feature]]).

  return c.json({ received: true, credited });
});

export default webhooks;
