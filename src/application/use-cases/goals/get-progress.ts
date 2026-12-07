import type { GoalProgress } from "@/domain/entities/goal-progress";
import type { GoalRepository } from "@/domain/interfaces/goal.repository";
import { calculatePercentage } from "@/lib/progress";

export class GetGoalProgress {
  constructor(private readonly goals: GoalRepository) {}

  async execute(id: string): Promise<GoalProgress | null> {
    const goal = await this.goals.findById(id);

    if (!goal || goal.status === "draft") return null;

    return {
      goalId: goal.id,
      currentAmount: goal.currentAmount,
      targetAmount: goal.targetAmount,
      percentage: calculatePercentage(goal.currentAmount, goal.targetAmount),
    };
  }
}
