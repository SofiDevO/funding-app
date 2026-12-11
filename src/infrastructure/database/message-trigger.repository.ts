import type { MessageTrigger } from "@/domain/entities/message-trigger";
import type { MessageTriggerRepository } from "@/domain/interfaces/message-trigger.repository";
import { executeQuery, executeSingle } from "./d1-connection";

interface TriggerRow {
  id: string;
  source_type: MessageTrigger["sourceType"];
  source_id: string;
  donor_id: string | null;
  donor_name: string;
  source_title: string;
  source_image: string | null;
  amount: number;
  quantity: number | null;
  message: string | null;
  status: MessageTrigger["status"];
  created_at: string;
  used_at: string | null;
}

const TRIGGER_SELECT = `
  SELECT mt.id,
         CASE WHEN mt.donation_id IS NOT NULL THEN 'goal' ELSE 'tip' END AS source_type,
         COALESCE(mt.donation_id, mt.tip_order_id) AS source_id,
         mt.donor_id,
         COALESCE(
           NULLIF(TRIM(u.username), ''),
           NULLIF(TRIM(d.user_name), ''),
           NULLIF(TRIM(o.user_name), ''),
           'Donante'
         ) AS donor_name,
         COALESCE(g.title, t.product_name) AS source_title,
         COALESCE(g.image_url, t.product_image) AS source_image,
         ROUND(COALESCE(d.credited, d.amount, o.total), 2) AS amount,
         o.quantity AS quantity,
         mt.message, mt.status, mt.created_at, mt.used_at
  FROM message_triggers mt
  LEFT JOIN users u ON u.id = mt.donor_id
  LEFT JOIN donations d ON d.id = mt.donation_id
  LEFT JOIN goals g ON g.id = d.goal_id
  LEFT JOIN tip_orders o ON o.id = mt.tip_order_id
  LEFT JOIN tips t ON t.id = o.tip_id`;

function mapTrigger(row: TriggerRow): MessageTrigger {
  return {
    id: row.id,
    sourceType: row.source_type,
    sourceId: row.source_id,
    donorId: row.donor_id,
    donorName: row.donor_name,
    sourceTitle: row.source_title,
    sourceImage: row.source_image,
    amount: row.amount,
    quantity: row.quantity,
    message: row.message,
    status: row.status,
    createdAt: row.created_at,
    usedAt: row.used_at,
  };
}

/** D1 persistence for payment-backed, one-use message triggers. */
export class D1MessageTriggerRepository implements MessageTriggerRepository {
  constructor(private readonly db: D1Database) {}

  async grantForDonation(donationId: string, donorId: string | null): Promise<void> {
    await this.db.prepare(
      `INSERT OR IGNORE INTO message_triggers (id, donor_id, donation_id, status)
       SELECT ?, d.donor_id, d.id, 'available'
       FROM donations d
       WHERE d.id = ? AND d.status = 'completed' AND (? IS NULL OR d.donor_id = ?)`,
    ).bind(crypto.randomUUID(), donationId, donorId, donorId).run();
  }

  async grantForTipOrder(tipOrderId: string, donorId: string | null): Promise<void> {
    await this.db.prepare(
      `INSERT OR IGNORE INTO message_triggers (id, donor_id, tip_order_id, status)
       SELECT ?, o.donor_id, o.id, 'available'
       FROM tip_orders o
       WHERE o.id = ? AND o.status = 'completed' AND (? IS NULL OR o.donor_id = ?)`,
    ).bind(crypto.randomUUID(), tipOrderId, donorId, donorId).run();
  }

  async findByIdForDonor(id: string, donorId: string | null): Promise<MessageTrigger | null> {
    const row = await executeSingle<TriggerRow>(
      this.db,
      `${TRIGGER_SELECT} WHERE mt.id = ? AND (? IS NULL OR mt.donor_id = ?) LIMIT 1`,
      [id, donorId, donorId],
    );
    return row ? mapTrigger(row) : null;
  }

  async findByPaymentForDonor(
    paymentId: string,
    sourceType: "goal" | "tip",
    donorId: string | null,
  ): Promise<MessageTrigger | null> {
    const sourceColumn = sourceType === "goal" ? "donation_id" : "tip_order_id";
    const row = await executeSingle<TriggerRow>(
      this.db,
      `${TRIGGER_SELECT}
       WHERE mt.${sourceColumn} = (
         SELECT ${sourceType === "goal" ? "id" : "id"}
         FROM ${sourceType === "goal" ? "donations" : "tip_orders"}
         WHERE payment_id = ?
       ) AND (? IS NULL OR mt.donor_id = ?) LIMIT 1`,
      [paymentId, donorId, donorId],
    );
    return row ? mapTrigger(row) : null;
  }

  async listForDonor(donorId: string): Promise<MessageTrigger[]> {
    const rows = await executeQuery<TriggerRow>(
      this.db,
      `${TRIGGER_SELECT} WHERE mt.donor_id = ? ORDER BY mt.created_at DESC, mt.id DESC`,
      [donorId],
    );
    return rows.map(mapTrigger);
  }

  async saveDraft(id: string, donorId: string, message: string): Promise<boolean> {
    const result = await this.db.prepare(
      `UPDATE message_triggers SET message = ?
       WHERE id = ? AND donor_id = ? AND status = 'available'`,
    ).bind(message, id, donorId).run();
    return (result.meta.changes ?? 0) > 0;
  }

  async publishToWall(id: string, donorId: string | null, message: string): Promise<boolean> {
    const trigger = await this.findByIdForDonor(id, donorId);
    if (!trigger || trigger.status !== "available") return false;
    const statements = trigger.sourceType === "goal"
      ? [
          this.db.prepare(
            `UPDATE donations SET message = ?
             WHERE id = ? AND (? IS NULL OR donor_id = ?) AND status = 'completed'
               AND (message IS NULL OR TRIM(message) = '')`,
          ).bind(message, trigger.sourceId, donorId, donorId),
          this.db.prepare(
            `UPDATE message_triggers SET message = ?, status = 'wall_only', used_at = datetime('now')
             WHERE id = ? AND (? IS NULL OR donor_id = ?) AND status = 'available'
               AND EXISTS (SELECT 1 FROM donations WHERE id = ? AND message = ?)`,
          ).bind(message, id, donorId, donorId, trigger.sourceId, message),
        ]
      : [
          this.db.prepare(
            `UPDATE tip_orders SET message = ?
             WHERE id = ? AND (? IS NULL OR donor_id = ?) AND status = 'completed'
               AND (message IS NULL OR TRIM(message) = '')`,
          ).bind(message, trigger.sourceId, donorId, donorId),
          this.db.prepare(
            `UPDATE message_triggers SET message = ?, status = 'wall_only', used_at = datetime('now')
             WHERE id = ? AND (? IS NULL OR donor_id = ?) AND status = 'available'
               AND EXISTS (SELECT 1 FROM tip_orders WHERE id = ? AND message = ?)`,
          ).bind(message, id, donorId, donorId, trigger.sourceId, message),
        ];
    const results = await this.db.batch(statements);
    return (results[0]?.meta.changes ?? 0) > 0 && (results[1]?.meta.changes ?? 0) > 0;
  }

  async queueForStream(id: string, donorId: string | null, message: string): Promise<boolean> {
    const trigger = await this.findByIdForDonor(id, donorId);
    if (!trigger || trigger.status !== "available") return false;
    const sourceTable = trigger.sourceType === "goal" ? "donations" : "tip_orders";
    const sourceIdColumn = "id";
    const source = this.db.prepare(
      `UPDATE ${sourceTable} SET message = ?
       WHERE ${sourceIdColumn} = ? AND (? IS NULL OR donor_id = ?) AND status = 'completed'
         AND (message IS NULL OR TRIM(message) = '')`,
    ).bind(message, trigger.sourceId, donorId, donorId);
    const state = this.db.prepare(
      `UPDATE message_triggers SET message = ?, status = 'queued', used_at = datetime('now')
       WHERE id = ? AND (? IS NULL OR donor_id = ?) AND status = 'available'
         AND EXISTS (SELECT 1 FROM ${sourceTable} WHERE id = ? AND message = ?)`,
    ).bind(message, id, donorId, donorId, trigger.sourceId, message);
    const results = await this.db.batch([source, state]);
    return (results[0]?.meta.changes ?? 0) > 0 && (results[1]?.meta.changes ?? 0) > 0;
  }

  async markSent(id: string): Promise<boolean> {
    const result = await this.db.prepare(
      `UPDATE message_triggers SET status = 'sent'
       WHERE id = ? AND status = 'queued'`,
    ).bind(id).run();
    return (result.meta.changes ?? 0) > 0;
  }
}
