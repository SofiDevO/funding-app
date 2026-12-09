import { grossUpFees } from "@/lib/fees";
import type { GoalRepository } from "@/domain/interfaces/goal.repository";
import type { PaymentProvider } from "@/domain/interfaces/payment-provider";

export class CreateCheckout {
  constructor(
    private readonly goals: GoalRepository,
    private readonly payments: PaymentProvider,
  ) {}

  async execute(data: {
    goalId: string;
    amount: number;
    coverFees: boolean;
    username?: string;
    userEmail?: string;
    donorId?: string;
    origin: string;
  }): Promise<{ url: string } | null> {
    const goal = await this.goals.findById(data.goalId);

    if (!goal || goal.status !== "active") return null;

    const gross = data.coverFees ? grossUpFees(data.amount) : data.amount;

    const checkout = await this.payments.createCheckout({
      goalId: data.goalId,
      amount: gross,
      intendedAmount: data.amount,
      coverFees: data.coverFees,
      userName: data.username ?? "",
      userEmail: data.userEmail ?? "",
      donorId: data.donorId,
      origin: data.origin,
    });

    return { url: checkout.url };
  }
}
