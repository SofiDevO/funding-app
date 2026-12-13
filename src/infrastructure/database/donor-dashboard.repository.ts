import type {
  DonorContributionSummary,
  DonorDonation,
  DonorMessage,
  DonorSnackPurchase,
} from "@/domain/entities/donor-dashboard";
import type { DonorDashboardRepository } from "@/domain/interfaces/donor-dashboard.repository";
import { executeQuery, executeSingle } from "./d1-connection";

interface SummaryRow {
  total_paid: number;
  donation_count: number;
  supported_goal_count: number;
  last_donation_at: string | null;
}

interface DonationRow {
  id: string;
  goal_id: string;
  goal_title: string;
  goal_image_url: string;
  amount: number;
  status: DonorDonation["status"];
  message: string | null;
  created_at: string;
}

interface SnackPurchaseRow {
  id: string;
  product_name: string;
  product_image: string;
  quantity: number;
  total: number;
  status: DonorSnackPurchase["status"];
  created_at: string;
}

interface DonorMessageRow {
  id: string;
  type: DonorMessage["type"];
  amount: number;
  message: string;
  created_at: string;
}

/** D1 read model keyed by the stable id of the signed-in donor. */
export class D1DonorDashboardRepository implements DonorDashboardRepository {
  constructor(private readonly db: D1Database) {}

  async findContributionSummary(donorId: string): Promise<DonorContributionSummary> {
    const row = await executeSingle<SummaryRow>(
      this.db,
      `SELECT
         COALESCE(SUM(CASE WHEN status = 'completed' THEN amount ELSE 0 END), 0) AS total_paid,
         SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS donation_count,
         COUNT(DISTINCT CASE WHEN status = 'completed' THEN goal_id END) AS supported_goal_count,
         MAX(CASE WHEN status = 'completed' THEN created_at END) AS last_donation_at
       FROM donations
       WHERE donor_id = ?`,
      [donorId],
    );

    return {
      totalPaid: Number(row?.total_paid ?? 0),
      donationCount: Number(row?.donation_count ?? 0),
      supportedGoalCount: Number(row?.supported_goal_count ?? 0),
      lastDonationAt: row?.last_donation_at ?? null,
    };
  }

  async findRecentDonations(donorId: string, limit: number): Promise<DonorDonation[]> {
    const rows = await executeQuery<DonationRow>(
      this.db,
      `SELECT d.id, d.goal_id, g.title AS goal_title, g.image_url AS goal_image_url,
              d.amount, d.status, d.message, d.created_at
       FROM donations d
       JOIN goals g ON g.id = d.goal_id
       WHERE d.donor_id = ?
       ORDER BY d.created_at DESC, d.id DESC
       LIMIT ?`,
      [donorId, limit],
    );

    return rows.map((row) => ({
      id: row.id,
      goalId: row.goal_id,
      goalTitle: row.goal_title,
      goalImageUrl: row.goal_image_url,
      amount: Number(row.amount),
      status: row.status,
      message: row.message,
      createdAt: row.created_at,
    }));
  }

  async findRecentSnackPurchases(
    donorId: string,
    email: string,
    limit: number,
  ): Promise<DonorSnackPurchase[]> {
    const rows = await executeQuery<SnackPurchaseRow>(
      this.db,
      `SELECT o.id, t.product_name, t.product_image, o.quantity, o.total, o.status, o.created_at
       FROM tip_orders o
       JOIN tips t ON t.id = o.tip_id
       WHERE o.donor_id = ?
          OR (o.donor_id IS NULL AND LOWER(TRIM(o.user_email)) = LOWER(TRIM(?)))
       ORDER BY o.created_at DESC, o.id DESC
       LIMIT ?`,
      [donorId, email, limit],
    );

    return rows.map((row) => ({
      id: row.id,
      productName: row.product_name,
      productImage: row.product_image,
      quantity: Number(row.quantity),
      total: Number(row.total),
      status: row.status,
      createdAt: row.created_at,
    }));
  }

  async findRecentMessages(
    donorId: string,
    email: string,
    limit: number,
  ): Promise<DonorMessage[]> {
    const rows = await executeQuery<DonorMessageRow>(
      this.db,
      `SELECT * FROM (
         SELECT d.id, 'goal' AS type, d.amount, d.message, d.created_at
         FROM donations d
         WHERE d.donor_id = ? AND d.status = 'completed'
           AND d.message IS NOT NULL AND TRIM(d.message) != ''

         UNION ALL

         SELECT o.id, 'tip' AS type, o.total AS amount, o.message, o.created_at
         FROM tip_orders o
         WHERE (o.donor_id = ? OR (o.donor_id IS NULL AND LOWER(TRIM(o.user_email)) = LOWER(TRIM(?))))
           AND o.status = 'completed'
           AND o.message IS NOT NULL AND TRIM(o.message) != ''
       )
       ORDER BY created_at DESC, id DESC
       LIMIT ?`,
      [donorId, donorId, email, limit],
    );

    return rows.map((row) => ({
      id: row.id,
      type: row.type,
      amount: Number(row.amount),
      message: row.message,
      createdAt: row.created_at,
    }));
  }
}
