/** Completed donor contributions shown in the private dashboard summary. */
export interface DonorContributionSummary {
  totalPaid: number;
  donationCount: number;
  supportedGoalCount: number;
  lastDonationAt: string | null;
}

/** A single donation record for the signed-in donor's history. */
export interface DonorDonation {
  id: string;
  goalId: string;
  goalTitle: string;
  goalImageUrl: string;
  amount: number;
  status: "pending" | "completed" | "failed";
  message: string | null;
  createdAt: string;
}

/** A completed or pending snack purchase owned by the signed-in donor. */
export interface DonorSnackPurchase {
  id: string;
  productName: string;
  productImage: string;
  quantity: number;
  total: number;
  status: "pending" | "completed" | "failed";
  createdAt: string;
}

/** A donor's message from either a goal contribution or a Tip order. */
export interface DonorMessage {
  id: string;
  type: "goal" | "tip";
  amount: number;
  message: string;
  createdAt: string;
}

/** Read model for the donor dashboard; it is assembled from completed donations. */
export interface DonorDashboard {
  summary: DonorContributionSummary;
  recentDonations: DonorDonation[];
  snackPurchases: DonorSnackPurchase[];
  recentMessages: DonorMessage[];
}
