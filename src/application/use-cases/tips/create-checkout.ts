import type { TipOrderRepository } from "@/domain/interfaces/tip-order.repository";
import type { TipRepository } from "@/domain/interfaces/tip.repository";
import type { TipCheckoutProvider } from "@/domain/interfaces/payment-provider";

/** Creates a Stripe Checkout session using the active D1 price as authority. */
export class CreateTipCheckout {
  constructor(
    private readonly tips: TipRepository,
    private readonly orders: TipOrderRepository,
    private readonly payments: TipCheckoutProvider,
  ) {}

  async execute(data: {
    tipId: string;
    quantity: number;
    userName?: string;
    userEmail?: string;
    donorId?: string;
    origin: string;
  }): Promise<{ url: string } | null> {
    const tip = await this.tips.findById(data.tipId);
    if (!tip || tip.status !== "active") return null;

    const unitAmountMinor = Math.round(tip.price * 100);
    const orderId = crypto.randomUUID();
    const userName = data.userName ?? "";
    const userEmail = data.userEmail ?? "";

    const session = await this.payments.createTipCheckout({
      orderId,
      tipId: tip.id,
      title: tip.title,
      productName: tip.productName,
      quantity: data.quantity,
      unitAmountMinor,
      userName,
      userEmail,
      donorId: data.donorId,
      origin: data.origin,
    });

    await this.orders.createPending({
      id: orderId,
      tipId: tip.id,
      quantity: data.quantity,
      unitPrice: unitAmountMinor / 100,
      total: (unitAmountMinor * data.quantity) / 100,
      donorId: data.donorId ?? null,
      userName,
      userEmail,
      paymentId: session.sessionId,
    });

    return { url: session.url };
  }
}
