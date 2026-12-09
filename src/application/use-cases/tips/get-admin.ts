import type { Tip } from "@/domain/entities/tip";
import type { TipRepository } from "@/domain/interfaces/tip.repository";

/** Returns active and inactive products for the admin inventory. */
export class GetAdminTips {
  constructor(private readonly tips: TipRepository) {}

  execute(): Promise<Tip[]> {
    return this.tips.findAll();
  }
}
