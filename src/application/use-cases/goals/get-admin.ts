import type { Goal } from "@/domain/entities/goal";
import type { GoalRepository } from "@/domain/interfaces/goal.repository";

/**
 * Admin listing: every goal, including drafts, paused and completed ones.
 * Public pages keep using `GetGoals`, which only returns active goals.
 */
export class GetAdminGoals {
  constructor(private readonly goals: GoalRepository) {}

  async execute(): Promise<Goal[]> {
    return this.goals.findAllForAdmin();
  }
}
