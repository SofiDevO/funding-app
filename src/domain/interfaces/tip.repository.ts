import type { Tip, TipCreate } from "../entities/tip";

/** Persistence boundary for the fixed-price Tip aggregate. */
export interface TipRepository {
  findAll(): Promise<Tip[]>;
  findActive(): Promise<Tip[]>;
  findById(id: string): Promise<Tip | null>;
  create(data: TipCreate): Promise<Tip>;
  update(id: string, data: Partial<TipCreate>): Promise<Tip | null>;
  /** Deletes only when there are no orders; returns why a delete did not happen. */
  delete(id: string): Promise<"deleted" | "not-found" | "has-orders">;
}
