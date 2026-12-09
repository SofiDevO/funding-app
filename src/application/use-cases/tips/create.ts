import type { Tip, TipCreate } from "@/domain/entities/tip";
import type { TipRepository } from "@/domain/interfaces/tip.repository";

export class CreateTip {
  constructor(private readonly tips: TipRepository) {}

  execute(data: TipCreate): Promise<Tip> {
    return this.tips.create(data);
  }
}
