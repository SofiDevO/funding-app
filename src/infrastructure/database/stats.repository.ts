import type {
  AdminOverview,
  GoalProgressSummary,
  RecentDonation,
  RecentMessage,
  TipsSummary,
} from "@/domain/entities/admin-overview";
import type { Goal } from "@/domain/entities/goal";
import type { TopContributor } from "@/domain/entities/top-contributor";
import type { StatsRepository } from "@/domain/interfaces/stats.repository";
import { executeQuery, executeSingle } from "./d1-connection";

interface TopContributorRow {
  user_name: string
  profile_picture: string | null
  total: number
  donation_count: number
  last_donation_at: string
}

interface AdminOverviewRow {
  total_goals: number;
  active_goals: number;
  completed_goals: number;
  draft_goals: number;
  total_raised: number;
  total_donations: number;
}

interface RecentDonationRow {
  id: string;
  goal_id: string;
  goal_title: string;
  user_name: string;
  profile_picture: string | null;
  amount: number;
  message: string | null;
  status: RecentDonation["status"];
  created_at: string;
}

interface GoalProgressRow {
  id: string;
  title: string;
  image_url: string;
  status: Goal["status"];
  current_amount: number;
  target_amount: number;
}

interface RecentMessageRow {
  id: string;
  user_name: string;
  profile_picture: string | null;
  message: string;
  amount: number;
  type: RecentMessage["type"];
  product_name: string | null;
  quantity: number | null;
  created_at: string;
}

interface TipsSummaryRow {
  active_tips: number;
  total_orders: number;
  revenue: number;
}

export class D1StatsRepository implements StatsRepository {
  // DI por constructor: new D1StatsRepository(c.get("db"))
  constructor(private readonly db: D1Database) {}

  async findTopDonors(limit: number): Promise<TopContributor[]> {
    const rows = await executeQuery<TopContributorRow>(
      this.db,
      `
        WITH completed AS (
          SELECT
            COALESCE('account:' || donor_id, 'anonymous:' || LOWER(TRIM(user_email))) AS donor_key,
            donor_id,
            user_name,
            amount,
            created_at
          FROM donations
          WHERE status = 'completed'
        ),
        totals AS (
          SELECT
            donor_key,
            ROUND(SUM(amount), 2) AS total,
            COUNT(*)              AS donation_count,
            MAX(created_at)       AS last_donation_at
          FROM completed
          GROUP BY donor_key
        ),
        latest AS (
          SELECT donor_key, user_name
                 , donor_id
          FROM (
            SELECT
              donor_key,
              donor_id,
              user_name,
              ROW_NUMBER() OVER (
                PARTITION BY donor_key
                ORDER BY created_at DESC
              ) AS rn
            FROM completed
          )
          WHERE rn = 1
        )
        SELECT
          COALESCE(u.username, l.user_name) AS user_name,
          u.profile_picture,
          t.total,
          t.donation_count,
          t.last_donation_at
        FROM totals t
        JOIN latest l ON l.donor_key = t.donor_key
        LEFT JOIN users u ON u.id = l.donor_id
        ORDER BY t.total DESC, t.donation_count DESC, t.last_donation_at ASC
        LIMIT ?
      `,
      [limit],
    );

    return rows.map((row) => ({
      userName: row.user_name,
      profilePicture: row.profile_picture,
      total: row.total,
      donationCount: row.donation_count,
      lastDonationAt: row.last_donation_at,
    }));
  }

  async findTopContributor(): Promise<TopContributor | null> {
    const [top] = await this.findTopDonors(1);
    // Sin donaciones completadas no hay top: es un estado valido.
    return top ?? null;
  }

  async findOverview(): Promise<AdminOverview> {
    const row = await executeSingle<AdminOverviewRow>(
      this.db,
      `
        SELECT
          (SELECT COUNT(*) FROM goals)                            AS total_goals,
          (SELECT COUNT(*) FROM goals WHERE status = 'active')    AS active_goals,
          (SELECT COUNT(*) FROM goals WHERE status = 'completed') AS completed_goals,
          (SELECT COUNT(*) FROM goals WHERE status = 'draft')     AS draft_goals,
          (SELECT COALESCE(SUM(current_amount), 0) FROM goals)    AS total_raised,
          (SELECT COUNT(*) FROM donations
            WHERE status = 'completed')                           AS total_donations
      `,
    )

    // The query always returns one row; the fallback keeps the type honest.
    return {
      totalGoals: Number(row?.total_goals ?? 0),
      activeGoals: Number(row?.active_goals ?? 0),
      completedGoals: Number(row?.completed_goals ?? 0),
      draftGoals: Number(row?.draft_goals ?? 0),
      totalRaised: Number(row?.total_raised ?? 0),
      totalDonations: Number(row?.total_donations ?? 0),
    }
  }

  async findRecentDonations(limit: number): Promise<RecentDonation[]> {
    const rows = await executeQuery<RecentDonationRow>(
      this.db,
      `
        SELECT
          d.id,
          d.goal_id,
          g.title           AS goal_title,
          d.user_name,
          u.profile_picture,
          d.amount,
          d.message,
          d.status,
          d.created_at
        FROM donations d
        JOIN goals g ON g.id = d.goal_id
        LEFT JOIN users u ON u.id = d.donor_id
        ORDER BY d.created_at DESC
        LIMIT ?
      `,
      [limit],
    )

    return rows.map((row) => ({
      id: row.id,
      goalId: row.goal_id,
      goalTitle: row.goal_title,
      userName: row.user_name,
      profilePicture: row.profile_picture,
      amount: row.amount,
      message: row.message,
      status: row.status,
      createdAt: row.created_at,
    }))
  }

  async findGoalProgress(limit: number): Promise<GoalProgressSummary[]> {
    const rows = await executeQuery<GoalProgressRow>(
      this.db,
      `
        SELECT id, title, image_url, status, current_amount, target_amount
        FROM goals
        ORDER BY
          CASE status
            WHEN 'active' THEN 0
            WHEN 'paused' THEN 1
            WHEN 'draft' THEN 2
            ELSE 3
          END,
          updated_at DESC
        LIMIT ?
      `,
      [limit],
    )

    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      imageUrl: row.image_url,
      status: row.status,
      currentAmount: row.current_amount,
      targetAmount: row.target_amount,
    }))
  }

  async findRecentMessages(limit: number): Promise<RecentMessage[]> {
    // Unified wall: completed donations and tips that left a message.
    const rows = await executeQuery<RecentMessageRow>(
      this.db,
      `
        SELECT * FROM (
          SELECT
            d.id,
            d.user_name,
            u.profile_picture,
            d.message,
            d.amount,
            'goal' AS type,
            NULL AS product_name,
            NULL AS quantity,
            d.created_at
          FROM donations d
          LEFT JOIN users u ON u.id = d.donor_id
          WHERE d.message IS NOT NULL AND d.status = 'completed'

          UNION ALL

          SELECT
            o.id,
            o.user_name,
            u.profile_picture,
            o.message,
            o.total,
            'tip' AS type,
            t.product_name,
            o.quantity,
            o.created_at
          FROM tip_orders o
          LEFT JOIN users u ON LOWER(u.email) = LOWER(TRIM(o.user_email))
          LEFT JOIN tips t ON t.id = o.tip_id
          WHERE o.message IS NOT NULL AND o.status = 'completed'
        )
        ORDER BY created_at DESC
        LIMIT ?
      `,
      [limit],
    )

    return rows.map((row) => ({
      userName: row.user_name,
      id: row.id,
      profilePicture: row.profile_picture,
      message: row.message,
      amount: row.amount,
      type: row.type,
      productName: row.product_name,
      quantity: row.quantity,
      createdAt: row.created_at,
    }))
  }

  async findTipsSummary(): Promise<TipsSummary> {
    const row = await executeSingle<TipsSummaryRow>(
      this.db,
      `
        SELECT
          (SELECT COUNT(*) FROM tips WHERE status = 'active')        AS active_tips,
          (SELECT COUNT(*) FROM tip_orders WHERE status = 'completed') AS total_orders,
          (SELECT COALESCE(SUM(total), 0) FROM tip_orders
            WHERE status = 'completed')                              AS revenue
      `,
    )

    return {
      activeTips: Number(row?.active_tips ?? 0),
      totalOrders: Number(row?.total_orders ?? 0),
      revenue: Number(row?.revenue ?? 0),
    }
  }
}
