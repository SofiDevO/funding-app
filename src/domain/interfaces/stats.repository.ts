import type {
  AdminOverview,
  GoalProgressSummary,
  RecentDonation,
  RecentMessage,
  TipsSummary,
} from "../entities/admin-overview";
import type { TopContributor } from "../entities/top-contributor";
import type { TopDonor } from "../entities/top-donor";

/**
 * Read-only aggregates used by public stats and the admin dashboard.
 *
 * Implementations may use any storage engine; the contract only speaks in
 * domain read models.
 */
export interface StatsRepository {
  findTopContributor(): Promise<TopContributor | null>;
  findTopDonors(limit: number): Promise<TopDonor[]>;
  findOverview(): Promise<AdminOverview>;
  findRecentDonations(limit: number): Promise<RecentDonation[]>;
  findGoalProgress(limit: number): Promise<GoalProgressSummary[]>;
  findRecentMessages(limit: number): Promise<RecentMessage[]>;
  findTipsSummary(): Promise<TipsSummary>;
}
