import type { TipOrder, TipOrderCreate } from "../entities/tip-order";
import type { VerifiedTipOrder } from "./payment-provider";

/** Persistence boundary for Tips purchased through Stripe Checkout. */
export interface TipOrderRepository {
  createPending(data: TipOrderCreate): Promise<void>;
  recordStripeResult(data: VerifiedTipOrder): Promise<void>;
  findByPaymentId(paymentId: string): Promise<TipOrder | null>;
  saveMessage(paymentId: string, message: string): Promise<boolean>;
}
