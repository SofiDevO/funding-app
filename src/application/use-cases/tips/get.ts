import type { Tip } from "@/domain/entities/tip";
import type { TipRepository } from "@/domain/interfaces/tip.repository";

/** Returns only active tips for the public home and catalog. */
export class GetTips {
  constructor(private readonly tips: TipRepository) {}

  execute(): Promise<Tip[]> {
    return this.tips.findActive();
  }
}
