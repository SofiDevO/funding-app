import type { Goal } from "@/domain/entities/goal";
import type { GoalRepository } from "@/domain/interfaces/goal.repository";

/** Returns the goals the community already completed, newest first. */
export class GetCompletedGoals {
  constructor(private readonly goals: GoalRepository) {}

  async execute(): Promise<Goal[]> {
    return this.goals.findCompleted();
  }
}
