import type { Tip, TipCreate } from "@/domain/entities/tip";
import type { TipRepository } from "@/domain/interfaces/tip.repository";

export class UpdateTip {
  constructor(private readonly tips: TipRepository) {}

  execute(id: string, data: Partial<TipCreate>): Promise<Tip | null> {
    return this.tips.update(id, data);
  }
}
