import type { TipRepository } from "@/domain/interfaces/tip.repository";

export class DeleteTip {
  constructor(private readonly tips: TipRepository) {}

  execute(id: string): ReturnType<TipRepository["delete"]> {
    return this.tips.delete(id);
  }
}
