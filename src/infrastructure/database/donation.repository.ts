import type { Donation, DonationCreate } from "@/domain/entities/donation";
import type { DonationRepository } from "@/domain/interfaces/donation.repository";
import { executeQuery, executeSingle } from "./d1-connection";

interface DonationRow {
  id: string;
  goal_id: string;
  donor_id: string | null;
  user_name: string;
  user_email: string;
  amount: number;
  credited: number | null;
  message: string;
  payment_method: string;
  payment_id: string | null;
  status: Donation["status"];
  created_at: string;
}
export class D1DonationRepository implements DonationRepository {
  constructor(private readonly db: D1Database) {}

  private mapRow(row: DonationRow): Donation {
    return {
      id: row.id,
      goalId: row.goal_id,
      donorId: row.donor_id,
      userName: row.user_name,
      userEmail: row.user_email,
      amount: row.amount,
      credited: row.credited ?? row.amount,
      message: row.message,
      paymentMethod: row.payment_method,
      paymentId: row.payment_id,
      status: row.status,
      createdAt: row.created_at,
    };
  }

  async findById(id: string): Promise<Donation | null> {
    const row = await executeSingle<DonationRow>(
      this.db,
      "SELECT * FROM donations WHERE  id = ?",
      [id],
    );
    return row ? this.mapRow(row) : null;
  }

  async findByGoalId(goalId: string): Promise<Donation[]> {
    const row = await executeQuery<DonationRow>(
      this.db,
      "SELECT * FROM donations WHERE goal_id = ? ORDER BY created_at DESC",
      [goalId],
    );
    return row.map((row) => this.mapRow(row));
  }

  async findByPaymentID(paymentId: string): Promise<Donation | null> {
    const row = await executeSingle<DonationRow>(
      this.db,
      "SELECT *  FROM donations WHERE payment_id = ?",
      [paymentId]
    );
    return row ? this.mapRow(row) : null;
  };

  /**
   * Fulfills a paid checkout exactly once. The four statements run in one D1
   * batch (transaction): insert the donation as `pending`, credit the goal
   * only while that row is still pending, complete the goal when it reached its
   * target, and mark the donation `completed`. A retry of the same `payment_id`
   * finds a completed row, so the goal is not credited again; a crash inside
   * the batch rolls the whole thing back.
   */
  async settle(
    data: DonationCreate & { paymentId: string; credited: number },
  ): Promise<boolean> {
    const results = await this.db.batch([
      this.db
        .prepare(
          `
            INSERT INTO donations (id, goal_id, donor_id, user_name, user_email, amount, credited, payment_method, payment_id, status)
            VALUES (?, ?, ?, ?, ?, ?, ?, 'stripe', ?, 'pending')
            ON CONFLICT(payment_id) DO NOTHING
          `,
        )
        .bind(
          crypto.randomUUID(),
          data.goalId,
          data.donorId,
          data.userName,
          data.userEmail,
          data.amount,
          data.credited,
          data.paymentId,
        ),
      this.db
        .prepare(
          `
            UPDATE goals
            SET current_amount = current_amount + ?, updated_at = datetime('now')
            WHERE id = ? AND EXISTS (
              SELECT 1 FROM donations
              WHERE payment_id = ? AND status = 'pending'
            )
          `,
        )
        .bind(data.credited, data.goalId, data.paymentId),
      this.db
        .prepare(
          `
            UPDATE goals
            SET status = 'completed', updated_at = datetime('now')
            WHERE id = ? AND status = 'active' AND current_amount >= target_amount
          `,
        )
        .bind(data.goalId),
      this.db
        .prepare(
          `
            UPDATE donations
            SET status = 'completed'
            WHERE payment_id = ? AND status = 'pending'
          `,
        )
        .bind(data.paymentId),
    ]);

    // Statement index 1 is the goal credit; its `changes` is 0 on a replay.
    return (results[1]?.meta.changes ?? 0) > 0;
  }

  async updateStatus(id: string, status: Donation["status"]): Promise<void> {
    await this.db
      .prepare("UPDATE donations SET status = ? WHERE id = ?")
      .bind(status, id)
      .run();
  }

  async saveMessage(id: string, message: string): Promise<boolean> {
    // Guarda de un solo mensaje: si la fila ya tiene uno, no lo sobrescribe.
    const result = await this.db
      .prepare(
        `UPDATE donations SET message = ?
         WHERE id = ? AND (message IS NULL OR message = '')`,
      )
      .bind(message, id)
      .run();
    return (result.meta.changes ?? 0) > 0;
  }

  async findMessage(
    limit: number = 50,
  ): Promise<Pick<Donation, "userName" | "message" | "createdAt">[]> {
    const rows = await executeQuery<DonationRow>(
      this.db,
      `SELECT user_name, message,created_at FROM donations WHERE message IS NOT NULL AND  message != '' AND status = 'completed' ORDER BY created_at DESC LIMIT ?`,
      [limit],
    )
    return rows.map((row) => ({
      userName: row.user_name,
      message: row.message,
      createdAt: row.created_at,
    }));
  }
}
