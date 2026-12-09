import type { Tip, TipCreate } from "../../domain/entities/tip";
import type { TipRepository } from "../../domain/interfaces/tip.repository";
import { executeQuery, executeSingle } from "./d1-connection";

interface TipRow {
  id: string;
  title: string;
  product_name: string;
  product_image: string;
  category: string | null;
  price: number;
  status: Tip["status"];
  sort_order: number;
  created_at: string;
  updated_at: string;
}

/** D1 adapter that translates database naming and lifecycle rules to domain types. */
export class D1TipRepository implements TipRepository {
  constructor(private readonly db: D1Database) {}

  private mapRow(row: TipRow): Tip {
    return {
      id: row.id,
      title: row.title,
      productName: row.product_name,
      productImage: row.product_image,
      category: row.category,
      price: row.price,
      status: row.status,
      sortOrder: row.sort_order,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  async findAll(): Promise<Tip[]> {
    const rows = await executeQuery<TipRow>(
      this.db,
      "SELECT * FROM tips ORDER BY sort_order ASC, created_at DESC",
    );
    return rows.map((row) => this.mapRow(row));
  }

  async findActive(): Promise<Tip[]> {
    const rows = await executeQuery<TipRow>(
      this.db,
      "SELECT * FROM tips WHERE status = ? ORDER BY sort_order ASC, created_at DESC",
      ["active"],
    );
    return rows.map((row) => this.mapRow(row));
  }

  async findById(id: string): Promise<Tip | null> {
    const row = await executeSingle<TipRow>(
      this.db,
      "SELECT * FROM tips WHERE id = ?",
      [id],
    );
    return row ? this.mapRow(row) : null;
  }

  async create(data: TipCreate): Promise<Tip> {
    const id = crypto.randomUUID();
    await this.db
      .prepare(
        `INSERT INTO tips
           (id, title, product_name, product_image, category, price, status, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        id,
        data.title,
        data.productName,
        data.productImage,
        data.category ?? null,
        data.price,
        data.status ?? "active",
        data.sortOrder ?? 0,
      )
      .run();

    const created = await this.findById(id);
    if (!created) throw new Error("Tip creation failed: row not found after INSERT");
    return created;
  }

  async update(id: string, data: Partial<TipCreate>): Promise<Tip | null> {
    const columns: Record<keyof TipCreate, string> = {
      title: "title",
      productName: "product_name",
      productImage: "product_image",
      category: "category",
      price: "price",
      status: "status",
      sortOrder: "sort_order",
    };
    const sets: string[] = [];
    const values: unknown[] = [];

    for (const [key, column] of Object.entries(columns)) {
      const value = data[key as keyof TipCreate];
      if (value === undefined) continue;
      sets.push(`${column} = ?`);
      values.push(key === "category" && value === "" ? null : value);
    }

    if (sets.length > 0) {
      await this.db
        .prepare(
          `UPDATE tips SET ${sets.join(", ")}, updated_at = datetime('now') WHERE id = ?`,
        )
        .bind(...values, id)
        .run();
    }

    return this.findById(id);
  }

  async delete(id: string): Promise<"deleted" | "not-found" | "has-orders"> {
    // The conditional DELETE makes the order check and deletion one SQLite
    // statement, avoiding a check-then-delete race with a concurrent checkout.
    const result = await this.db
      .prepare(
        `DELETE FROM tips
         WHERE id = ?
           AND NOT EXISTS (SELECT 1 FROM tip_orders WHERE tip_id = ?)`,
      )
      .bind(id, id)
      .run();

    if (result.meta.changes > 0) return "deleted";

    const tip = await this.findById(id);
    if (!tip) return "not-found";

    const order = await executeSingle<{ id: string }>(
      this.db,
      "SELECT id FROM tip_orders WHERE tip_id = ? LIMIT 1",
      [id],
    );
    return order ? "has-orders" : "deleted";
  }
}
