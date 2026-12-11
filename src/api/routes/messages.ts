// src/api/routes/messages.ts
// Sub-app Hono de messages. Se monta en /api desde src/fetch.ts, asi que los
// endpoints quedan en /api/thank-you y /api/thank-you/message.

import { Hono } from "hono";
import { env } from "cloudflare:workers";

import type { AppEnv } from "@/types/env";
import { D1DonationRepository } from "@/infrastructure/database/donation.repository";
import { D1GoalRepository } from "@/infrastructure/database/goal.repository";
import { GetThankYou } from "@/application/use-cases/donations/get-thank-you";
import { BadRequestError, ConflictError, NotFoundError } from "../errors/http-error";
import { thankYouMessageSchema, thankYouQuerySchema } from "../schemas/donation-schema";
import { parseBody } from "../middleware/validate";
import { SaveDonationMessage } from "@/application/use-cases/donations/save-message";
import { D1TipOrderRepository } from "@/infrastructure/database/tip-order.repository";
import { SaveTipOrderMessage } from "@/application/use-cases/tips/save-order-message";
import { D1MessageTriggerRepository } from "@/infrastructure/database/message-trigger.repository";
import { optionalAuth } from "@/api/middleware/auth";
import { PublishStreamAlert } from "@/application/use-cases/obs/publish-stream-alert";
import { CloudflareAlertBroadcaster } from "@/infrastructure/realtime/cloudflare-alert-broadcaster";

const messages = new Hono<AppEnv>();


messages.get("/thank-you", async (c) => {
  const parsed = thankYouQuerySchema.safeParse(c.req.query());

  if (!parsed.success) {
    throw new BadRequestError("Parametros invalidos: session_id");
  }

  if (parsed.data.type === "tip") {
    const tipOrder = await new D1TipOrderRepository(c.get("db")).findByPaymentId(
      parsed.data.session_id,
    );
    if (!tipOrder || tipOrder.status !== "completed") {
      throw new NotFoundError("Pedido de tip no encontrado");
    }
    c.header("Cache-Control", "no-store");
    return c.json({ tipOrder });
  }

  const result = await new GetThankYou(
    new D1DonationRepository(c.get("db")),
    new D1GoalRepository(c.get("db")),
  ).execute({ sessionId: parsed.data.session_id });

  if (!result) throw new NotFoundError("Donacion no encontrada");
  if (!result.goal) throw new NotFoundError("Meta no encontrada");

  return c.json({ donation: result.donation, goal: result.goal });
});


messages.post("/thank-you/message", optionalAuth, async (c)=>{
    const body = await parseBody(c, thankYouMessageSchema);
    const sessionUser = c.get("optionalUser");

    // The payment session id is the bearer credential for this endpoint, so
    // guests publish through their trigger too; a signed donor session only
    // narrows the lookup to that donor's own trigger.
    const donorId = sessionUser?.role === "donor" ? sessionUser.id : null;
    {
        const triggers = new D1MessageTriggerRepository(c.get("db"));
        const trigger = await triggers.findByPaymentForDonor(
            body.session_id,
            body.type === "tip" ? "tip" : "goal",
            donorId,
        );

        if (trigger) {
            if (trigger.status !== "available") {
                throw new ConflictError("Este mensaje ya fue utilizado");
            }
            const streamResult = body.destination === "stream"
                ? await new PublishStreamAlert(
                    triggers,
                    new CloudflareAlertBroadcaster(env.OBS_BROADCASTER),
                  ).execute({ trigger, message: body.message })
                : null;
            const saved = body.destination === "stream"
                ? streamResult?.published === true
                : await triggers.publishToWall(trigger.id, donorId, body.message);
            if (!saved) throw new ConflictError("Este mensaje ya fue utilizado");
            return c.json({
                success: true,
                status: body.destination === "stream" ? "queued" : "wall_only",
                deliveredToStream: streamResult?.delivered ?? 0,
            });
        }
    }

    if (body.type === "tip") {
        const orders = new D1TipOrderRepository(c.get("db"));
        const saved = await new SaveTipOrderMessage(orders).execute({
            paymentId: body.session_id,
            message: body.message,
        });
        if (saved) return c.json({ success: true });

        const order = await orders.findByPaymentId(body.session_id);
        if (!order || order.status !== "completed") {
            throw new NotFoundError("Pedido de tip no encontrado");
        }
        throw new ConflictError("Este pedido ya tiene un mensaje");
    }

    const result = await new SaveDonationMessage(
        new D1DonationRepository(c.get("db")),
    ).execute({
        sessionId: body.session_id,
        message: body.message,
    });

    if (!result.ok && result.reason === "not_found") {
        throw new NotFoundError("Donacion no encontrada");
    }
    if (!result.ok) {
        throw new ConflictError("Esta donacion ya tiene un mensaje");
    }
    return c.json({ success: true })
})

export default messages;
