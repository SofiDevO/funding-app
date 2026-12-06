import type { Donation } from "@/domain/entities/donation";
import type { Goal } from "@/domain/entities/goal";
import type { DonationRepository } from "@/domain/interfaces/donation.repository";
import type { GoalRepository } from "@/domain/interfaces/goal.repository";

export class GetThankYou {
  constructor(
    private readonly donations: DonationRepository,
    private readonly goals: GoalRepository,
  ) {}
  async execute(data: { orderId: string; email: string }): Promise<{
    donation: Donation;
    goal: Goal | null;
  } | null> {
    const donation = await this.donations.findByPaymentID(data.orderId);
    if (!donation || donation.userEmail !== data.email) return null;

    const goal = await this.goals.findById(donation.goalId);
    return { donation, goal };
  }
}
