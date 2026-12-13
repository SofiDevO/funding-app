import type {
  DonorContributionSummary,
  DonorDonation,
  DonorMessage,
  DonorSnackPurchase,
} from "@/domain/entities/donor-dashboard";

/** Read-only data contract for one donor's private contribution dashboard. */
export interface DonorDashboardRepository {
  findContributionSummary(donorId: string): Promise<DonorContributionSummary>;
  findRecentDonations(donorId: string, limit: number): Promise<DonorDonation[]>;
  findRecentSnackPurchases(donorId: string, email: string, limit: number): Promise<DonorSnackPurchase[]>;
  findRecentMessages(donorId: string, email: string, limit: number): Promise<DonorMessage[]>;
}
