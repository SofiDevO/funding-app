/** Fixed-price product that a supporter can gift to the creator. */
export interface Tip {
  id: string;
  title: string;
  productName: string;
  productImage: string;
  category: string | null;
  price: number;
  status: "active" | "inactive";
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

/** Fields accepted when creating a tip; the repository owns ID generation. */
export interface TipCreate {
  title: string;
  productName: string;
  productImage: string;
  category?: string;
  price: number;
  status?: Tip["status"];
  sortOrder?: number;
}
