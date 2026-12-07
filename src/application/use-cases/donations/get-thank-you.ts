import type { Donation } from "@/domain/entities/donation";
import type { Goal } from "@/domain/entities/goal";
import type { DonationRepository } from "@/domain/interfaces/donation.repository";
import type { GoalRepository } from "@/domain/interfaces/goal.repository";

export class GetThankYou {
  constructor(
    private readonly donations: DonationRepository,
    private readonly goals: GoalRepository,
  ) {}
  async execute(data: { sessionId: string }): Promise<{
    donation: Donation;
    goal: Goal | null;
  } | null> {
    const donation = await this.donations.findByPaymentID(data.sessionId);

    // The webhook inserts the row as `pending` and completes it in the same
    // transaction, so a pending row means the credit has not landed yet (or
    // the checkout is still being confirmed). The client retries the GET.
    if (!donation || donation.status !== "completed") return null;

    const goal = await this.goals.findById(donation.goalId);
    return { donation, goal };
  }
}
