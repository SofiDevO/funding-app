import type { TipOrder } from "@/domain/entities/tip-order";
import type { TipOrderRepository } from "@/domain/interfaces/tip-order.repository";
import type { TipOrderCreate } from "@/domain/entities/tip-order";
import type { VerifiedTipOrder } from "@/domain/interfaces/payment-provider";
import { executeSingle } from "./d1-connection";

interface TipOrderRow {
  id: string;
  tip_id: string;
  product_name: string;
  product_image: string;
  quantity: number;
  unit_price: number;
  total: number;
  donor_id: string | null;
  user_name: string;
  user_email: string;
  message: string | null;
  payment_id: string | null;
  status: TipOrder["status"];
  created_at: string;
}

/** D1 adapter for pending and webhook-confirmed Tip purchases. */
export class D1TipOrderRepository implements TipOrderRepository {
  constructor(private readonly db: D1Database) {}

  async createPending(data: TipOrderCreate): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO tip_orders
           (id, tip_id, quantity, unit_price, total, donor_id, user_name, user_email, payment_id, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')
         ON CONFLICT(id) DO NOTHING`,
      )
      .bind(
        data.id,
        data.tipId,
        data.quantity,
        data.unitPrice,
        data.total,
        data.donorId,
        data.userName,
        data.userEmail,
        data.paymentId,
      )
      .run();
  }

  /**
   * Upserts the signed Stripe result so a webhook that arrives before the
   * checkout request finishes saving its pending row is still fulfilled.
   * Completed orders cannot be downgraded by a later retry or failure event.
   */
  async recordStripeResult(data: VerifiedTipOrder): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO tip_orders
           (id, tip_id, quantity, unit_price, total, donor_id, user_name, user_email, payment_id, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           payment_id = excluded.payment_id,
           status = CASE
             WHEN tip_orders.status = 'completed' THEN 'completed'
             ELSE excluded.status
           END,
           user_name = CASE
             WHEN excluded.user_name != '' THEN excluded.user_name
             ELSE tip_orders.user_name
           END,
           user_email = CASE
             WHEN excluded.user_email != '' THEN excluded.user_email
             ELSE tip_orders.user_email
           END,
           donor_id = COALESCE(tip_orders.donor_id, excluded.donor_id)
         WHERE tip_orders.payment_id IS NULL
            OR tip_orders.payment_id = excluded.payment_id`,
      )
      .bind(
        data.orderId,
        data.tipId,
        data.quantity,
        data.unitPrice,
        data.total,
        data.donorId,
        data.userName,
        data.userEmail,
        data.paymentId,
        data.status,
      )
      .run();
  }

  async findByPaymentId(paymentId: string): Promise<TipOrder | null> {
    const row = await executeSingle<TipOrderRow>(
      this.db,
      `SELECT o.id, o.tip_id, t.product_name, t.product_image,
              o.quantity, o.unit_price, o.total, o.user_name, o.user_email, o.message,
              o.donor_id, o.payment_id, o.status, o.created_at
       FROM tip_orders o
       JOIN tips t ON t.id = o.tip_id
       WHERE o.payment_id = ?
       LIMIT 1`,
      [paymentId],
    );

    if (!row) return null;
    return {
      id: row.id,
      tipId: row.tip_id,
      productName: row.product_name,
      productImage: row.product_image,
      quantity: Number(row.quantity),
      unitPrice: Number(row.unit_price),
      total: Number(row.total),
      donorId: row.donor_id,
      userName: row.user_name,
      userEmail: row.user_email,
      message: row.message,
      paymentId: row.payment_id,
      status: row.status,
      createdAt: row.created_at,
    };
  }

  async saveMessage(paymentId: string, message: string): Promise<boolean> {
    const result = await this.db
      .prepare(
        `UPDATE tip_orders
         SET message = ?
         WHERE payment_id = ?
           AND status = 'completed'
           AND (message IS NULL OR message = '')`,
      )
      .bind(message, paymentId)
      .run();
    return (result.meta.changes ?? 0) > 0;
  }
}
