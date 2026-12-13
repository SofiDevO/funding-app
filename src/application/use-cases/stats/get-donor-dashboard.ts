import type { DonorDashboard } from "@/domain/entities/donor-dashboard";
import type { DonorDashboardRepository } from "@/domain/interfaces/donor-dashboard.repository";

const HISTORY_LIMIT = 100;

/** Composes the donor's headline totals and recent history without knowing D1. */
export class GetDonorDashboard {
  constructor(private readonly donors: DonorDashboardRepository) {}

  async execute(donorId: string, email: string): Promise<DonorDashboard> {
    const [summary, recentDonations, snackPurchases, recentMessages] = await Promise.all([
      this.donors.findContributionSummary(donorId),
      this.donors.findRecentDonations(donorId, HISTORY_LIMIT),
      this.donors.findRecentSnackPurchases(donorId, email, HISTORY_LIMIT),
      this.donors.findRecentMessages(donorId, email, HISTORY_LIMIT),
    ]);
    return { summary, recentDonations, snackPurchases, recentMessages };
  }
}
