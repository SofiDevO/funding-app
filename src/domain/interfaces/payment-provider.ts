/**
 * Payment gateway contract for one-time payments.
 *
 * The domain only knows that a checkout can be created and that a webhook can
 * be verified. Everything Stripe-specific (REST paths, signature format,
 * metadata keys) lives in the infrastructure implementation
 * (`src/infrastructure/payments/stripe-provider.ts`).
 */
export interface PaymentProvider {
  /**
   * Creates a hosted checkout and returns its identifier and redirect URL.
   *
   * `amount` is the **gross** amount in currency units (e.g. `32.48` = $32.48)
   * — the total the donor will be charged, already grossed up when `coverFees`
   * is true. `intendedAmount` is the net the donor wanted to donate and is
   * persisted in the provider metadata so the webhook can credit the goal with
   * the net instead of the gross.
   */
  createCheckout(params: {
    goalId: string;
    amount: number;
    intendedAmount: number;
    coverFees: boolean;
    userName: string;
    userEmail: string;
    donorId?: string;
    origin: string;
  }): Promise<{ sessionId: string; url: string }>;

  /**
   * Verifies a webhook request and extracts the paid order, if any.
   *
   * - `valid: false` means the signature is missing, malformed or incorrect
   *   (or the timestamp is outside the replay tolerance). The route answers
   *   `401`.
   * - `valid: true, order: null` means the request is authentic but not
   *   actionable (another event type, an unpaid session, missing metadata).
   *   The route answers `200` so the provider does not retry forever.
   * - `valid: true, order` means a paid checkout that must be fulfilled.
   */
  verifyWebhook(
    body: string,
    signature: string,
  ): Promise<WebhookVerification>;
}

/** Stripe Checkout contract for a fixed-price Tip purchase. */
export interface TipCheckoutProvider {
  createTipCheckout(params: {
    orderId: string;
    tipId: string;
    title: string;
    productName: string;
    quantity: number;
    unitAmountMinor: number;
    userName: string;
    userEmail: string;
    donorId?: string;
    origin: string;
  }): Promise<{ sessionId: string; url: string }>;
}

/** A Checkout event verified by Stripe and ready to persist. */
export interface VerifiedDonationOrder {
  kind: "donation";
  /** Goal UUID sent in the checkout metadata. */
  goalId: string;
  /** Authenticated donor id from signed Checkout metadata; null for guests. */
  donorId: string | null;
  /** Name entered by the donor in Checkout (may be empty). */
  userName: string;
  /** Email entered by the donor in Checkout (may be empty). */
  userEmail: string;
  /** Gross amount charged, in MXN units (not cents). */
  amount: number;
  /** Net amount the donor intended to donate, or `null` for legacy sessions. */
  intendedAmount: number | null;
  /** Provider payment identifier (Stripe Checkout Session id). */
  paymentId: string;
}

/** Paid or failed Stripe Checkout order for a fixed-price Tip. */
export interface VerifiedTipOrder {
  kind: "tip";
  status: "completed" | "failed";
  orderId: string;
  tipId: string;
  /** Authenticated donor id from signed Checkout metadata; null for guests. */
  donorId: string | null;
  quantity: number;
  unitPrice: number;
  total: number;
  userName: string;
  userEmail: string;
  paymentId: string;
}

export type VerifiedOrder = VerifiedDonationOrder | VerifiedTipOrder;

/** Result of verifying a webhook request. */
export interface WebhookVerification {
  /** Whether the signature (and timestamp) is authentic. */
  valid: boolean;
  /** Paid order to fulfill, or `null` when the event is not actionable. */
  order: VerifiedOrder | null;
}
