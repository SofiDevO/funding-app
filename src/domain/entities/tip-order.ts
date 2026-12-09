/** A Stripe Checkout order for a fixed-price Tip product. */
export interface TipOrder {
  id: string;
  tipId: string;
  productName: string;
  productImage: string;
  quantity: number;
  unitPrice: number;
  total: number;
  donorId: string | null;
  userName: string;
  userEmail: string;
  message: string | null;
  paymentId: string | null;
  status: "pending" | "completed" | "failed";
  createdAt: string;
}

export interface TipOrderCreate {
  id: string;
  tipId: string;
  quantity: number;
  unitPrice: number;
  total: number;
  donorId: string | null;
  userName: string;
  userEmail: string;
  paymentId: string;
}
