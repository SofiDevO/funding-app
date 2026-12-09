import type { MessageTrigger } from "@/domain/entities/message-trigger";
import type { ObsAlertPayload } from "@/domain/entities/obs-alert";
import type { AlertBroadcaster } from "@/domain/interfaces/alert-broadcaster";
import type { MessageTriggerRepository } from "@/domain/interfaces/message-trigger.repository";

/** Keeps TTS input short so a single alert stays inside the free tier. */
const MAX_SPEECH_CHARS = 300;

/** Result of publishing one alert to the stream. */
export interface PublishStreamAlertResult {
  /** `true` when the trigger moved to `queued` and the alert stayed queued. */
  published: boolean;
  /** Number of overlays that received the alert in this request. */
  delivered: number;
}

/**
 * Publishes a paid message to the OBS overlay and consumes its trigger.
 *
 * The alert is queued in the Durable Object first. If the D1 transition fails
 * (for example, a concurrent publish won the race), the queued alert is
 * cancelled so a consumed trigger never plays a second time.
 */
export class PublishStreamAlert {
  constructor(
    private readonly triggers: MessageTriggerRepository,
    private readonly broadcaster: AlertBroadcaster,
  ) {}

  async execute(input: {
    trigger: MessageTrigger;
    message: string;
  }): Promise<PublishStreamAlertResult> {
    if (input.trigger.status !== "available") {
      return { published: false, delivered: 0 };
    }

    const alert = buildObsAlert(input.trigger, input.message);
    const { delivered } = await this.broadcaster.enqueue(alert);

    try {
      const queued = await this.triggers.queueForStream(
        input.trigger.id,
        input.trigger.donorId,
        input.message,
      );
      if (queued) return { published: true, delivered };
    } catch (error) {
      await this.cancel(alert.id);
      throw error;
    }

    await this.cancel(alert.id);
    return { published: false, delivered: 0 };
  }

  private async cancel(id: string): Promise<void> {
    try {
      await this.broadcaster.cancel(id);
    } catch (error) {
      console.error("Could not cancel queued OBS alert", error);
    }
  }
}

/** Builds the overlay payload from a trigger plus the final message. */
export function buildObsAlert(
  trigger: MessageTrigger,
  message: string,
): ObsAlertPayload {
  const isDonation = trigger.sourceType === "goal";
  const quantity = isDonation ? null : (trigger.quantity ?? 1);
  const amountLabel = Number.isInteger(trigger.amount)
    ? String(trigger.amount)
    : trigger.amount.toFixed(2);

  const speech = isDonation
    ? `${trigger.donorName} donó ${amountLabel} pesos. ${message}`
    : `${trigger.donorName} te envió ${quantity} ${trigger.sourceTitle}. ${message}`;

  return {
    id: trigger.id,
    kind: isDonation ? "donation" : "tip",
    donorName: trigger.donorName,
    amount: trigger.amount,
    currency: "MXN",
    message,
    speech: truncateSpeech(speech),
    sourceTitle: trigger.sourceTitle,
    quantity,
    createdAt: new Date().toISOString(),
  };
}

function truncateSpeech(text: string): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (normalized.length <= MAX_SPEECH_CHARS) return normalized;
  return `${normalized.slice(0, MAX_SPEECH_CHARS - 3).trimEnd()}...`;
}
