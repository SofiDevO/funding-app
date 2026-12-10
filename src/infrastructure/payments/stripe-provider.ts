import type {
  PaymentProvider,
  TipCheckoutProvider,
  WebhookVerification,
} from "@/domain/interfaces/payment-provider";
import { MAX_TIP_ORDER_QUANTITY, MIN_TIP_PRICE_MXN } from "@/consts";

/**
 * Configuration for the Stripe integration.
 *
 * The secret key and the webhook secret never leave Cloudflare: they are
 * bindings/secrets (`wrangler secret put`), not `vars`.
 */
export interface StripeConfig {
  secretKey: string;
  webhookSecret: string;
  productId: string;
}

/**
 * Stripe REST API client used by the donations flow.
 *
 * Why the REST API instead of the `stripe` npm package? The Workers runtime
 * exposes `fetch` and Web Crypto natively, and the integration only needs two
 * endpoints (create a Checkout Session, verify a webhook). Avoiding the SDK
 * keeps the Worker bundle small and avoids Node compatibility shims.
 */
export class StripeProvider implements PaymentProvider, TipCheckoutProvider {
  constructor(private readonly config: StripeConfig) {}

  // ============================================
  // Checkout
  // ============================================

  /**
   * Creates a Stripe Checkout Session with an ad-hoc price attached to the
   * configured product.
   *
   * The backend is the authority for the amount: `unit_amount` is computed
   * here from `params.amount`, never read from the browser. Metadata travels
   * both on the Session and on the PaymentIntent so the webhook can find the
   * goal even if it listens to payment events in the future.
   */
  async createCheckout(params: {
    goalId: string;
    amount: number;
    intendedAmount: number;
    coverFees: boolean;
    userName: string;
    userEmail: string;
    donorId?: string;
    origin: string;
  }): Promise<{ sessionId: string; url: string }> {
    const body = new URLSearchParams();

    body.set("mode", "payment");
    body.set("submit_type", "donate");
    body.set("line_items[0][price_data][currency]", "mxn");
    body.set("line_items[0][price_data][product]", this.config.productId);
    body.set(
      "line_items[0][price_data][unit_amount]",
      String(Math.round(params.amount * 100)),
    );
    body.set("line_items[0][quantity]", "1");
    body.set(
      "success_url",
      `${params.origin}/thank-you?session_id={CHECKOUT_SESSION_ID}`,
    );
    body.set("cancel_url", params.origin);

    // The verified account identity travels in signed Checkout metadata so
    // the donation stays linked to the donor account. customer_email is
    // deliberately NOT set: Stripe locks a server-prefilled email, and a
    // donor may pay with a different inbox than their account email, so
    // Checkout asks for an editable payment email instead. The webhook
    // prefers the email captured by Checkout and uses donorEmail only as a
    // fallback.
    if (params.donorId && params.userEmail) {
      body.set("metadata[donorId]", params.donorId);
      body.set("metadata[donorEmail]", params.userEmail);
      body.set("metadata[donorName]", params.userName);
    }

    body.set("client_reference_id", params.goalId);
    body.set("metadata[goalId]", params.goalId);
    body.set("metadata[intendedAmount]", String(params.intendedAmount));
    body.set("metadata[coverFees]", String(params.coverFees));
    body.set("payment_intent_data[metadata][goalId]", params.goalId);
    body.set(
      "payment_intent_data[metadata][intendedAmount]",
      String(params.intendedAmount),
    );

    // Stable label for the Dashboard ("Checkout flows"): all sessions created
    // by this integration share it, so they can be compared as one flow.
    body.set("integration_identifier", INTEGRATION_IDENTIFIER);

    const res = await fetch(`${STRIPE_API}/checkout/sessions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.config.secretKey}`,
        "Content-Type": "application/x-www-form-urlencoded",
        "Stripe-Version": STRIPE_API_VERSION,
      },
      body,
    });

    const session = (await res.json()) as {
      id?: string;
      url?: string;
      error?: { message?: string };
    };

    if (!res.ok || !session.id || !session.url) {
      throw new Error(
        `Stripe checkout failed (${res.status}): ${session.error?.message ?? "unknown error"}`,
      );
    }

    return { sessionId: session.id, url: session.url };
  }

  /** Creates a fixed-price, quantity-aware hosted Checkout Session for a Tip. */
  async createTipCheckout(params: {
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
  }): Promise<{ sessionId: string; url: string }> {
    const body = new URLSearchParams();
    const metadata = {
      kind: "tip",
      orderId: params.orderId,
      tipId: params.tipId,
      quantity: String(params.quantity),
      unitAmountMinor: String(params.unitAmountMinor),
    };

    body.set("mode", "payment");
    body.set("line_items[0][price_data][currency]", "mxn");
    body.set("line_items[0][price_data][product_data][name]", params.productName);
    body.set("line_items[0][price_data][product_data][description]", params.title);
    body.set(
      "line_items[0][price_data][unit_amount]",
      String(params.unitAmountMinor),
    );
    body.set("line_items[0][quantity]", String(params.quantity));
    body.set(
      "success_url",
      `${params.origin}/thank-you?session_id={CHECKOUT_SESSION_ID}&type=tip`,
    );
    body.set("cancel_url", `${params.origin}/#tips`);
    body.set("client_reference_id", params.orderId);

    for (const [key, value] of Object.entries(metadata)) {
      body.set(`metadata[${key}]`, value);
      body.set(`payment_intent_data[metadata][${key}]`, value);
    }

    // Sin customer_email: Stripe pide un correo de pago editable (el donante
    // puede usar otro distinto al de su cuenta); donorId en metadata conserva
    // el vinculo con la cuenta.
    if (params.donorId && params.userEmail) {
      body.set("metadata[donorId]", params.donorId);
      body.set("metadata[donorEmail]", params.userEmail);
      body.set("metadata[donorName]", params.userName);
      body.set("payment_intent_data[metadata][donorId]", params.donorId);
      body.set("payment_intent_data[metadata][donorEmail]", params.userEmail);
      body.set("payment_intent_data[metadata][donorName]", params.userName);
    }

    // A unique eight-letter suffix lets Dashboard users compare individual
    // Checkout flows while retaining a recognizable `funding_app_tips` label.
    body.set("integration_identifier", createIntegrationIdentifier("tips"));

    const res = await fetch(`${STRIPE_API}/checkout/sessions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.config.secretKey}`,
        "Content-Type": "application/x-www-form-urlencoded",
        "Stripe-Version": STRIPE_API_VERSION,
      },
      body,
    });

    const session = (await res.json()) as {
      id?: string;
      url?: string;
      error?: { message?: string };
    };

    if (!res.ok || !session.id || !session.url) {
      throw new Error(
        `Stripe Tip checkout failed (${res.status}): ${session.error?.message ?? "unknown error"}`,
      );
    }

    return { sessionId: session.id, url: session.url };
  }

  // ============================================
  // Webhook
  // ============================================

  /**
   * Verifies the `Stripe-Signature` header and extracts the paid session.
   *
   * Stripe signs `${timestamp}.${rawBody}` with HMAC-SHA256 and sends:
   * `Stripe-Signature: t=<unix>,v1=<hex>[,v1=<hex>...]`.
   *
   * The timestamp is checked against a tolerance window to reject replayed
   * requests. Signature comparison is constant-time to avoid leaking the
   * expected digest byte by byte.
   */
  async verifyWebhook(
    body: string,
    signature: string,
  ): Promise<WebhookVerification> {
    const parsed = parseSignatureHeader(signature);
    if (!parsed) return INVALID;

    const now = Math.floor(Date.now() / 1000);
    if (Math.abs(now - parsed.timestamp) > WEBHOOK_TOLERANCE_SECONDS) {
      return INVALID;
    }

    const expected = await hmacSha256Hex(
      this.config.webhookSecret,
      `${parsed.timestamp}.${body}`,
    );
    const authentic = parsed.signatures.some((candidate) =>
      constantTimeEqualHex(expected, candidate),
    );
    if (!authentic) return INVALID;

    let event: StripeEvent;
    try {
      event = JSON.parse(body) as StripeEvent;
    } catch {
      // The signature is authentic, so this is our problem, not a retryable
      // delivery issue. Acknowledge it and move on.
      return { valid: true, order: null };
    }

    if (!FULFILLMENT_EVENTS.has(event.type)) {
      return { valid: true, order: null };
    }

    const session = event.data?.object;
    if (!session) return { valid: true, order: null };

    if (session.metadata?.kind === "tip") {
      return verifyTipCheckout(event.type, session);
    }

    // Delayed payment methods complete the session before the money arrives
    // (`payment_status: 'unpaid'`); `checkout.session.async_payment_succeeded`
    // arrives later with `paid`. Only credit paid sessions.
    if (session.payment_status !== "paid") return { valid: true, order: null };

    const goalId = session.metadata?.goalId;
    const amountTotal = session.amount_total;
    const paymentId = session.id;

    if (
      !goalId ||
      !paymentId ||
      typeof amountTotal !== "number" ||
      session.currency !== "mxn"
    ) {
      return { valid: true, order: null };
    }

    return {
      valid: true,
      order: {
        kind: "donation",
        goalId,
        donorId: session.metadata?.donorId ?? null,
        userName:
          session.metadata?.donorName ??
          session.customer_details?.name ??
          session.customer_details?.email ?? "",
        userEmail:
          session.customer_details?.email ??
          session.metadata?.donorEmail ??
          session.customer_email ?? "",
        amount: amountTotal / 100,
        intendedAmount: parseMetadataAmount(session.metadata?.intendedAmount),
        paymentId,
      },
    };
  }
}

// ============================================
// Constants
// ============================================

const STRIPE_API = "https://api.stripe.com/v1";

/** Pin the API version so response/event shapes do not drift silently. */
const STRIPE_API_VERSION = "2026-11-18.endive";

/** Reject signatures older than 5 minutes (same default as the Stripe SDK). */
const WEBHOOK_TOLERANCE_SECONDS = 300;

/**
 * Label shared by every Checkout Session created by this app.
 * Api version >= 2026-03-25.dahlia supports it.
 */
const INTEGRATION_IDENTIFIER = "funding_app_donations_kqztmwnb";

/**
 * Events that can fulfill a donation. `checkout.session.completed` covers
 * immediate payments; `async_payment_succeeded` covers delayed methods.
 */
const FULFILLMENT_EVENTS = new Set([
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "checkout.session.expired",
]);

const INVALID: WebhookVerification = { valid: false, order: null };

function createIntegrationIdentifier(flow: string): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz";
  const random = crypto.getRandomValues(new Uint8Array(8));
  const suffix = [...random]
    .map((value) => alphabet[value % alphabet.length])
    .join("");
  return `funding_app_${flow}_${suffix}`;
}

function verifyTipCheckout(
  eventType: string,
  session: NonNullable<StripeEvent["data"]>["object"],
): WebhookVerification {
  const metadata = session?.metadata;
  const orderId = metadata?.orderId;
  const tipId = metadata?.tipId;
  const quantity = Number(metadata?.quantity);
  const unitAmountMinor = Number(metadata?.unitAmountMinor);
  const paymentId = session?.id;
  const amountTotal = session?.amount_total;
  const isValidUuid = (value: string | undefined): value is string =>
    !!value && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

  if (
    !isValidUuid(orderId) ||
    !isValidUuid(tipId) ||
    !paymentId ||
    !Number.isInteger(quantity) ||
    quantity < 1 ||
    quantity > MAX_TIP_ORDER_QUANTITY ||
    !Number.isSafeInteger(unitAmountMinor) ||
    unitAmountMinor < MIN_TIP_PRICE_MXN * 100 ||
    session?.currency !== "mxn" ||
    typeof amountTotal !== "number" ||
    amountTotal !== unitAmountMinor * quantity
  ) {
    return { valid: true, order: null };
  }

  const isFailure =
    eventType === "checkout.session.async_payment_failed" ||
    eventType === "checkout.session.expired";
  if (!isFailure && session?.payment_status !== "paid") {
    return { valid: true, order: null };
  }

  return {
    valid: true,
    order: {
      kind: "tip",
      status: isFailure ? "failed" : "completed",
      orderId,
      tipId,
      donorId: metadata?.donorId && isValidUuid(metadata.donorId)
        ? metadata.donorId
        : null,
      quantity,
      unitPrice: unitAmountMinor / 100,
      total: amountTotal / 100,
      userName:
        metadata?.donorName ??
        session?.customer_details?.name ??
        session?.customer_details?.email ??
        "",
      userEmail:
        session?.customer_details?.email ??
        metadata?.donorEmail ??
        session?.customer_email ??
        "",
      paymentId,
    },
  };
}

// ============================================
// Helpers
// ============================================

interface ParsedSignature {
  timestamp: number;
  signatures: string[];
}

/**
 * Parses `t=...,v1=...` without trusting any part of the header.
 * Returns `null` when either the timestamp or a signature is missing.
 */
function parseSignatureHeader(header: string): ParsedSignature | null {
  if (!header) return null;

  let timestamp: number | null = null;
  const signatures: string[] = [];

  for (const part of header.split(",")) {
    const separator = part.indexOf("=");
    if (separator === -1) continue;

    const key = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();

    if (key === "t") {
      const parsed = Number(value);
      if (Number.isInteger(parsed)) timestamp = parsed;
    } else if (key === "v1" && value) {
      signatures.push(value);
    }
  }

  if (timestamp === null || signatures.length === 0) return null;
  return { timestamp, signatures };
}

/** HMAC-SHA256 of `payload`, hex encoded. Web Crypto only; no node:crypto. */
async function hmacSha256Hex(secret: string, payload: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));

  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Constant-time comparison for two hex strings.
 * `===` short-circuits on the first differing byte and leaks timing.
 */
function constantTimeEqualHex(expected: string, candidate: string): boolean {
  const a = expected.toLowerCase();
  const b = candidate.toLowerCase();
  if (a.length !== b.length) return false;

  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/** Metadata values are strings; convert to a positive number or `null`. */
function parseMetadataAmount(value: string | undefined): number | null {
  if (!value) return null;
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

// ============================================
// Stripe event types (only the fields this app reads)
// ============================================

interface StripeEvent {
  id?: string;
  type: string;
  data?: {
    object?: {
      id?: string;
      object?: string;
      amount_total?: number | null;
      currency?: string | null;
      payment_status?: string;
      customer_email?: string | null;
      customer_details?: {
        email?: string | null;
        name?: string | null;
      } | null;
      metadata?: Record<string, string> | null;
    };
  };
}
