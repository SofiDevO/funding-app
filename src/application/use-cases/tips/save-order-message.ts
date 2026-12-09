import type { TipOrderRepository } from "@/domain/interfaces/tip-order.repository";

/** Saves one public message on a completed Stripe Tip order. */
export class SaveTipOrderMessage {
  constructor(private readonly orders: TipOrderRepository) {}

  execute(data: { paymentId: string; message: string }): Promise<boolean> {
    return this.orders.saveMessage(data.paymentId, data.message);
  }
}
