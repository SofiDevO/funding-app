// src/api/routes/messages.ts
// Sub-app Hono de messages. Se monta en /api desde src/fetch.ts, asi que los
// endpoints quedan en /api/thank-you y /api/thank-you/message.

import { Hono } from "hono";

import type { AppEnv } from "@/types/env";
import { D1DonationRepository } from "@/infrastructure/database/donation.repository";
import { D1GoalRepository } from "@/infrastructure/database/goal.repository";
import { GetThankYou } from "@/application/use-cases/donations/get-thank-you";
import { BadRequestError, NotFoundError } from "../errors/http-error";
import { thankYouMessageSchema, thankYouQuerySchema } from "../schemas/donation-schema";
import { parseBody } from "../middleware/validate";
import { SaveDonationMesaage } from "@/application/use-cases/donations/save-message";

const messages = new Hono<AppEnv>();


messages.get("/thank-you", async (c) => {
  const parsed = thankYouQuerySchema.safeParse(c.req.query());

  if (!parsed.success) {
    throw new BadRequestError("Parametros invalidos: order_id, email");
  }

  const result = await new GetThankYou(
    new D1DonationRepository(c.get("db")),
    new D1GoalRepository(c.get("db")),
  ).execute({ orderId: parsed.data.order_id, email: parsed.data.email });

  if (!result) throw new NotFoundError("Donacion no encontrada");
  if (!result.goal) throw new NotFoundError("Meta no encontrada");

  return c.json({ donation: result.donation, goal: result.goal });
});


messages.post("/thank-you/message", async (c)=>{
    const body = await parseBody(c, thankYouMessageSchema);

    const saved = await new SaveDonationMesaage(
        new D1DonationRepository(c.get("db")),
    ).execute({
        orderId:body.order_id,
        email:body.email,
        message: body.message,
    });
    if(!saved) throw new NotFoundError("Donation notfound");
    return c.json({success: true})
})

export default messages;