/** Ranked donor read model that combines goal donations and snack orders. */
export interface TopDonor {
  userName: string;
  profilePicture: string | null;
  total: number;
  donationTotal: number;
  tipTotal: number;
  donationCount: number;
  tipCount: number;
  lastContributionAt: string;
}
