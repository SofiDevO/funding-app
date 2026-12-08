import type { AdminDashboard } from "@/domain/entities/admin-overview";
import type { StatsRepository } from "@/domain/interfaces/stats.repository";

/** How many rows each dashboard panel shows. */
const LIMITS = {
  donations: 7,
  goals: 5,
  messages: 4,
} as const;

/**
 * Composes the admin overview from independent read models.
 *
 * The queries do not depend on each other, so they run concurrently. The use
 * case only knows the `StatsRepository` contract, not D1.
 */
export class GetAdminOverview {
  constructor(private readonly stats: StatsRepository) {}

  async execute(): Promise<AdminDashboard> {
    const [
      overview,
      topContributor,
      recentDonations,
      goalProgress,
      recentMessages,
      tips,
    ] = await Promise.all([
      this.stats.findOverview(),
      this.stats.findTopContributor(),
      this.stats.findRecentDonations(LIMITS.donations),
      this.stats.findGoalProgress(LIMITS.goals),
      this.stats.findRecentMessages(LIMITS.messages),
      this.stats.findTipsSummary(),
    ]);

    return {
      ...overview,
      topContributor,
      recentDonations,
      goalProgress,
      recentMessages,
      tips,
    };
  }
}
