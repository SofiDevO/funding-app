/** Contribution kinds that can trigger an OBS alert. */
export type ObsAlertKind = "donation" | "tip";

/**
 * Payload pushed to the OBS alert overlay.
 *
 * `amount` is always MXN and uses the credited donation amount (the net the
 * donor intended), never the gross Stripe total. `speech` is the short text
 * sent to the TTS model; `message` is what the overlay displays.
 */
export interface ObsAlertPayload {
  id: string;
  kind: ObsAlertKind;
  donorName: string;
  amount: number;
  currency: "MXN";
  message: string;
  speech: string;
  sourceTitle: string;
  quantity: number | null;
  createdAt: string;
}
