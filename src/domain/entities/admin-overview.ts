import type { Goal } from "./goal";
import type { TopContributor } from "./top-contributor";

/**
 * Aggregated summary for the admin dashboard.
 *
 * Read model: it is not persisted. Every value comes from `COUNT`/`SUM`
 * subqueries over `goals` and `donations`.
 */
export interface AdminOverview {
  /** Every goal, including drafts. */
  totalGoals: number;
  /** Goals that can receive donations right now. */
  activeGoals: number;
  /** Goals closed by the community. */
  completedGoals: number;
  /** Goals still unpublished. */
  draftGoals: number;
  /** MXN credited to goals (intended net amount). */
  totalRaised: number;
  /** Donations with `status = 'completed'`. */
  totalDonations: number;
}

/**
 * Donation row shown in the "recent donations" panel.
 *
 * `amount` is the gross amount charged by Stripe (it includes the cover fee),
 * while `AdminOverview.totalRaised` is the net amount credited to goals.
 */
export interface RecentDonation {
  id: string;
  goalId: string;
  goalTitle: string;
  userName: string;
  profilePicture: string | null;
  amount: number;
  message: string | null;
  status: "pending" | "completed" | "failed";
  createdAt: string;
}

/**
 * Goal row shown in the progress panel.
 *
 * The percentage is not stored: the UI derives it with
 * `calculatePercentage(currentAmount, targetAmount)`.
 */
export interface GoalProgressSummary {
  id: string;
  title: string;
  imageUrl: string;
  status: Goal["status"];
  currentAmount: number;
  targetAmount: number;
}

/** Entry of the unified recognition wall (donations + tips). */
export interface RecentMessage {
  id: string;
  userName: string;
  profilePicture: string | null;
  message: string;
  amount: number;
  type: "goal" | "tip";
  productName: string | null;
  coverImage: string | null;
  quantity: number | null;
  createdAt: string;
}

/** Tips inventory and sales summary. */
export interface TipsSummary {
  activeTips: number;
  totalOrders: number;
  revenue: number;
}

/** Everything the `/admin` overview renders in one request. */
export interface AdminDashboard extends AdminOverview {
  topContributor: TopContributor | null;
  recentDonations: RecentDonation[];
  goalProgress: GoalProgressSummary[];
  recentMessages: RecentMessage[];
  tips: TipsSummary;
}
